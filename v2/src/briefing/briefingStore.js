/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Storage Repository (Phase 1)
 * File-backed JSON repository matching the exact 1:1 schema of
 * `public.ai_daily_briefing_reports` (v2/db/migrations/001_create_ai_daily_briefing_reports.sql).
 *
 * Guarantees:
 * - Strict isolation from RAW_HISTORY and quantitative market tables.
 * - Schema + Investment Policy Guard enforced on every write.
 * - Prevents accidental overwrite of existing report IDs unless explicitly requested.
 * - Supports latest lookup, historical list (report_date DESC), and by-ID retrieval.
 * - Optional static sync to v2/prototype/briefing-data/ for static preview compatibility.
 */

const fs = require('fs');
const path = require('path');
const { validateBriefingSchema } = require('./briefingSchema');
const { validateBriefingPolicy } = require('./policyGuard');

const DEFAULT_DATA_DIR = path.resolve(__dirname, '../../data/briefings');
const DEFAULT_STATIC_MIRROR_DIR = path.resolve(__dirname, '../../prototype/briefing-data');

class BriefingStore {
  constructor({ dataDir = DEFAULT_DATA_DIR, staticMirrorDir = null } = {}) {
    this.dataDir = dataDir;
    this.reportsDir = path.join(this.dataDir, 'reports');
    this.indexPath = path.join(this.dataDir, 'index.json');
    this.staticMirrorDir = staticMirrorDir;
  }

  ensureDirs() {
    fs.mkdirSync(this.reportsDir, { recursive: true });
    if (this.staticMirrorDir) {
      fs.mkdirSync(path.join(this.staticMirrorDir, 'reports'), { recursive: true });
    }
  }

  sanitizeId(id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{3,120}$/.test(id)) {
      throw new Error(`Invalid report id format: ${id}`);
    }
    return id;
  }

  getReportFilePath(id) {
    const safeId = this.sanitizeId(id);
    return path.join(this.reportsDir, `${safeId}.json`);
  }

  readIndex() {
    if (!fs.existsSync(this.indexPath)) {
      return { schema_version: 'briefing-index-v1.0.0', updated_at: null, reports: [] };
    }
    return JSON.parse(fs.readFileSync(this.indexPath, 'utf8'));
  }

  writeIndex(entries) {
    const sorted = [...entries].sort((a, b) => {
      if (a.report_date !== b.report_date) return a.report_date < b.report_date ? 1 : -1;
      if (a.generated_at !== b.generated_at) return a.generated_at < b.generated_at ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
    const payload = {
      schema_version: 'briefing-index-v1.0.0',
      updated_at: new Date().toISOString(),
      reports: sorted
    };
    const json = JSON.stringify(payload, null, 2);
    fs.writeFileSync(this.indexPath, json, 'utf8');
    if (this.staticMirrorDir) {
      fs.writeFileSync(path.join(this.staticMirrorDir, 'index.json'), json, 'utf8');
    }
    return payload;
  }

  /**
   * Validates and persists a briefing report.
   * Rejects duplicate IDs unless allowOverwrite=true (protects historical reports from silent overwrite).
   */
  saveReport(rawReport, { allowOverwrite = false } = {}) {
    this.ensureDirs();

    const nowIso = new Date().toISOString();
    const report = {
      ...rawReport,
      report_version: rawReport.report_version || 'briefing-v1.0.0',
      created_at: rawReport.created_at || nowIso,
      updated_at: nowIso
    };

    const schemaCheck = validateBriefingSchema(report);
    if (!schemaCheck.valid) {
      const err = new Error(`Briefing schema validation failed: ${schemaCheck.errors.join('; ')}`);
      err.code = 'SCHEMA_VALIDATION_ERROR';
      err.details = schemaCheck.errors;
      throw err;
    }

    const policyCheck = validateBriefingPolicy(report);
    if (!policyCheck.passed) {
      const err = new Error(
        `Investment policy guard blocked report: ${policyCheck.violations.map((v) => `${v.code}(${v.label})`).join('; ')}`
      );
      err.code = 'POLICY_VIOLATION';
      err.details = policyCheck.violations;
      throw err;
    }

    report.policy_compliance = {
      passed: true,
      policy_version: policyCheck.policy_version,
      checked_at: nowIso
    };

    const filePath = this.getReportFilePath(report.id);
    if (fs.existsSync(filePath) && !allowOverwrite) {
      const err = new Error(`Report id "${report.id}" already exists. Historical reports cannot be silently overwritten.`);
      err.code = 'DUPLICATE_REPORT_ID';
      throw err;
    }

    const reportJson = JSON.stringify(report, null, 2);
    fs.writeFileSync(filePath, reportJson, 'utf8');
    if (this.staticMirrorDir) {
      fs.writeFileSync(path.join(this.staticMirrorDir, 'reports', `${report.id}.json`), reportJson, 'utf8');
    }

    const index = this.readIndex();
    const filtered = index.reports.filter((item) => item.id !== report.id);
    filtered.push({
      id: report.id,
      report_date: report.report_date,
      report_title: report.report_title,
      report_type: report.report_type,
      report_version: report.report_version,
      market_observation_date: report.market_observation_date,
      generated_at: report.generated_at,
      engine_data_status: report.engine_data_status,
      report_status: report.report_status
    });
    this.writeIndex(filtered);

    return report;
  }

  listReports({ includeDrafts = false, includeSuperseded = false } = {}) {
    const index = this.readIndex();
    return index.reports.filter((r) => {
      if (!includeDrafts && r.report_status === 'DRAFT') return false;
      if (!includeSuperseded && r.report_status === 'SUPERSEDED') return false;
      return true;
    });
  }

  getReportById(id) {
    const filePath = this.getReportFilePath(id);
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }

  getLatestReport() {
    const list = this.listReports({ includeDrafts: false });
    if (list.length === 0) return null;
    return this.getReportById(list[0].id);
  }
}

module.exports = {
  BriefingStore,
  DEFAULT_DATA_DIR,
  DEFAULT_STATIC_MIRROR_DIR
};
