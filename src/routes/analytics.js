'use strict';
// Rute API analitik bisnis: penegakan hak akses per peran dilakukan di server.

const { requireRole } = require('../lib/auth');
const { bad } = require('../lib/util');
const analytics = require('../services/analytics');
const analyticsStory = require('../services/analyticsStory');

const OPS_VIEW = requireRole('frontoffice', 'backoffice');
const BACKOFFICE = requireRole('backoffice');
const ADMIN_ONLY = requireRole('admin');

function isBackofficeOrAdmin(user) {
  return Boolean(user && (user.role === 'backoffice' || user.role === 'admin'));
}

module.exports = (r) => {
  r.get('/api/analytics/overview', OPS_VIEW, (ctx) => {
    return analytics.getOverview(ctx.query, {
      includeMoneyAndReviews: isBackofficeOrAdmin(ctx.user),
    });
  });

  r.get('/api/analytics/story', OPS_VIEW, (ctx) => {
    return analyticsStory.getStory(ctx.query, {
      includeMoneyAndReviews: isBackofficeOrAdmin(ctx.user),
    });
  });

  r.get('/api/analytics/snapshot', OPS_VIEW, (ctx) => {
    return analytics.getSnapshot(ctx.query.source);
  });

  r.get('/api/analytics/meta', OPS_VIEW, (ctx) => {
    return analytics.getMeta(ctx.query.source);
  });

  r.get('/api/analytics/template.csv', BACKOFFICE, (ctx) => {
    const csvText = analytics.buildTemplateCsv();
    ctx.res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="analytics-template.csv"',
      'X-Content-Type-Options': 'nosniff',
    });
    ctx.res.end(csvText);
  });

  r.post('/api/analytics/upload', BACKOFFICE, (ctx) => {
    const mode = String(ctx.body.mode || 'validate').trim().toLowerCase();
    if (mode !== 'validate' && mode !== 'commit') {
      throw bad("mode harus 'validate' atau 'commit'");
    }
    if (mode === 'validate') {
      const res = analytics.validateUploadRows(ctx.body.rows);
      return {
        mode: 'validate',
        validCount: res.validCount,
        errorCount: res.errorCount,
        errors: res.errors,
      };
    }
    const res = analytics.commitUploadRows(ctx.body.rows);
    if (res.errorCount > 0) {
      ctx.res.writeHead(400, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      });
      ctx.res.end(JSON.stringify({
        error: 'Terdapat baris tidak valid pada unggahan CSV',
        mode: 'commit',
        ...res,
      }));
      return;
    }
    return { mode: 'commit', ...res };
  });

  r.post('/api/analytics/rebuild-live', BACKOFFICE, () => {
    return analytics.rebuildLive();
  });

  r.post('/api/analytics/seed-demo', ADMIN_ONLY, () => {
    const { loadDemoCsv } = require('../../scripts/load-analytics-demo');
    return loadDemoCsv();
  });

  r.delete('/api/analytics/source/:source', ADMIN_ONLY, (ctx) => {
    return analytics.deleteSource(ctx.params.source);
  });
};
