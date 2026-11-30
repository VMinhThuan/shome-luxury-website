const assert = require('assert');
const fs = require('fs');

const controller = require('../src/controllers/quotePageController');
const categoryService = require('../src/services/categoryService');
const projectService = require('../src/services/projectService');
const QuotePage = require('../src/models/QuotePage');

const CATEGORY_A = 'tk-nt-chung-cu';
const CATEGORY_B = 'tk-nt-nha-pho';

const clone = value => JSON.parse(JSON.stringify(value));

const projects = new Map([
  ['1', { _id: '1', title: 'Công trình 1', categories: [CATEGORY_A], highlight: true, active: true }],
  ['2', { _id: '2', title: 'Công trình 2', categories: [CATEGORY_A], highlight: true, active: true }],
  ['3', { _id: '3', title: 'Công trình 3', categories: [CATEGORY_A], highlight: true, active: true }],
  ['4', { _id: '4', title: 'Công trình 4', categories: [CATEGORY_A], highlight: true, active: true }],
  ['5', { _id: '5', title: 'Công trình 5', categories: [CATEGORY_A], highlight: true, active: true }],
  ['6', { _id: '6', title: 'Công trình 6', categories: [CATEGORY_A], highlight: false, active: true }],
  ['9', { _id: '9', title: 'Công trình 9', categories: [CATEGORY_A], highlight: true, active: true }],
  ['7', { _id: '7', title: 'Công trình 7', categories: [CATEGORY_B], highlight: true, active: true }],
  ['8', { _id: '8', title: 'Công trình 8', categories: [CATEGORY_B], highlight: false, active: true }],
  ['hidden', { _id: 'hidden', title: 'Công trình ẩn', categories: [CATEGORY_A], highlight: true, active: false }]
]);

const categories = new Map([
  [CATEGORY_A, { _id: 'cat-a', code: CATEGORY_A, name: 'Nội thất chung cư' }],
  [CATEGORY_B, { _id: 'cat-b', code: CATEGORY_B, name: 'Nội thất nhà phố' }]
]);

let page;
let forcedContentReads = null;
let capturedUpdatePipeline = null;

function projectRows(options = {}) {
  let rows = [...projects.values()].filter(project => project.categories.includes(options.category));
  if (options.isHighlight === true) rows = rows.filter(project => project.highlight && project.active);
  if (options.status === 'published' || options.isVisible === true) rows = rows.filter(project => project.active);
  if (options.sort === 'order') rows = rows.filter(project => project._id !== '6');
  const excluded = new Set((options.excludeIds || []).map(String));
  rows = rows.filter(project => !excluded.has(String(project._id)));
  return { projects: rows.map(project => ({ _id: project._id, title: project.title })) };
}

function setPage(selections = {}) {
  page = {
    _id: 'quote-page-1',
    __v: 0,
    sections: { quoteProjects: clone(selections) }
  };
  forcedContentReads = null;
  capturedUpdatePipeline = null;
}

function installStubs() {
  categoryService.getCategoryByIdOrSlug = async value => categories.get(String(value)) || null;
  projectService.getProjects = async options => projectRows(options);
  projectService.getProjectByIdOrSlug = async value => {
    const project = projects.get(String(value));
    if (!project) return null;
    return {
      ...project,
      status: 'published',
      isPublished: true,
      isVisible: project.active,
      categoryIds: project._id === '6'
        ? [{ _id: categories.get(CATEGORY_A)._id }]
        : project.categories.map(code => ({ code }))
    };
  };
  controller.getContent = async () => {
    if (forcedContentReads && forcedContentReads.length) return clone(forcedContentReads.shift());
    return clone(page);
  };
  QuotePage.updateOne = async () => ({ acknowledged: true });
  QuotePage.findOneAndUpdate = (filter, update) => {
    if (Array.isArray(update)) {
      capturedUpdatePipeline = update;
      const incoming = update[0].$set.sections.$mergeObjects[0].$literal;
      const currentQuoteProjects = page.sections.quoteProjects || {};
      page.sections = { ...clone(incoming), quoteProjects: clone(currentQuoteProjects) };
      page.__v += 1;
      return page;
    }

    if (String(filter._id) !== String(page._id) || Number(filter.__v) !== Number(page.__v)) {
      return { lean: async () => null };
    }
    const path = Object.keys(update.$set)[0];
    const categoryCode = path.split('.').pop();
    page.sections.quoteProjects[categoryCode] = clone(update.$set[path]);
    page.__v += Number(update.$inc?.__v || 0);
    return { lean: async () => clone(page) };
  };
}

async function expectError(action, code, status) {
  let error;
  try { await action(); } catch (caught) { error = caught; }
  assert(error, `Expected ${code} error`);
  assert.strictEqual(error.code, code);
  assert.strictEqual(error.status, status);
  return error;
}

async function run() {
  const originals = {
    getCategory: categoryService.getCategoryByIdOrSlug,
    getProjects: projectService.getProjects,
    getProjectByIdOrSlug: projectService.getProjectByIdOrSlug,
    getContent: controller.getContent,
    updateOne: QuotePage.updateOne,
    findOneAndUpdate: QuotePage.findOneAndUpdate
  };
  installStubs();

  try {
    console.log('--- quote project selection unit/integration checks ---');

    setPage({ [CATEGORY_A]: [] });
    const emptyConfigured = await controller.getQuoteProjectSelection(CATEGORY_A);
    assert.deepStrictEqual(emptyConfigured.selectedIds, [], 'Configured empty menu does not fall back to Highlight');
    assert.deepStrictEqual(await controller.getHighlightedProjects(CATEGORY_A, { quoteProjects: { [CATEGORY_A]: [] } }), [], 'Public selection honors configured empty array');

    setPage({});
    const legacy = await controller.getQuoteProjectSelection(CATEGORY_A);
    assert.strictEqual(legacy.selectedIds.length, 5, 'Legacy Highlight migration exposes at most five projects');
    assert.deepStrictEqual(legacy.selectedIds, ['1', '2', '3', '4', '5']);
    assert.deepStrictEqual(
      (await controller.getHighlightedProjects(CATEGORY_A, {})).map(project => project._id),
      ['1', '2', '3', '4', '5'],
      'Legacy public fallback never renders more than five projects'
    );

    assert.deepStrictEqual(
      (await controller.getHighlightedProjects(CATEGORY_A, { quoteProjects: { [CATEGORY_A]: ['6', '2', '9', 'missing'] } })).map(project => project._id),
      ['6', '2', '9'],
      'Configured public selection keeps its saved order and filters stale IDs'
    );

    setPage({ [CATEGORY_A]: ['1', '2'], [CATEGORY_B]: ['7'] });
    await controller.updateQuoteProjectSelection(CATEGORY_A, '6', true);
    assert.deepStrictEqual(page.sections.quoteProjects[CATEGORY_A], ['1', '2', '6'], 'Selection is stored under the active menu only');
    assert.deepStrictEqual(page.sections.quoteProjects[CATEGORY_B], ['7'], 'Updating one menu does not overwrite another menu');

    setPage({ [CATEGORY_A]: ['1', '2', '3', '4', '5'] });
    const beforeLimit = clone(page);
    const limitError = await expectError(() => controller.updateQuoteProjectSelection(CATEGORY_A, '6', true), 'QUOTE_PROJECT_LIMIT_REACHED', 409);
    assert.deepStrictEqual(page, beforeLimit, 'Rejected sixth selection does not mutate the database state');
    assert.strictEqual(limitError.data.selectedIds.length, 5, 'Limit error contains replacement candidates');

    const replaced = await controller.updateQuoteProjectSelection(CATEGORY_A, '6', true, '3');
    assert.deepStrictEqual(replaced.selectedIds, ['1', '2', '4', '5', '6'], 'Replacement preserves relative order and appends the new project');
    assert.strictEqual(replaced.selectedIds.length, 5, 'Replacement remains capped at five');
    assert.deepStrictEqual((await controller.getQuoteProjectSelection(CATEGORY_A)).selectedIds, replaced.selectedIds, 'Selection order is stable after reload');

    const beforeBadReplacement = clone(page);
    await expectError(() => controller.updateQuoteProjectSelection(CATEGORY_A, '9', true, 'not-selected'), 'QUOTE_PROJECT_LIMIT_REACHED', 409);
    assert.deepStrictEqual(page, beforeBadReplacement, 'Invalid replacement does not partially mutate the old selection');

    projects.get('5').active = false;
    setPage({ [CATEGORY_A]: ['1', '2', '3', '4', '5'] });
    const staleCleaned = await controller.updateQuoteProjectSelection(CATEGORY_A, '6', true);
    assert.deepStrictEqual(staleCleaned.selectedIds, ['1', '2', '3', '4', '6'], 'Hidden/deleted projects do not consume a selection slot');
    projects.get('5').active = true;

    const hiddenError = await expectError(() => controller.updateQuoteProjectSelection(CATEGORY_A, 'hidden', true), 'QUOTE_PROJECT_NOT_AVAILABLE', 400);
    assert(hiddenError.message.includes('đang bị ẩn ngoài trang'), 'Published but hidden project explains the visibility requirement');
    const wrongMenuError = await expectError(() => controller.updateQuoteProjectSelection(CATEGORY_A, '7', true), 'QUOTE_PROJECT_NOT_AVAILABLE', 400);
    assert(wrongMenuError.message.includes('không thuộc menu báo giá này'), 'Published project in another menu explains the category requirement');

    setPage({ [CATEGORY_A]: ['1', '2', '3', '4'] });
    forcedContentReads = [clone(page), clone(page)];
    const concurrentResults = await Promise.allSettled([
      controller.updateQuoteProjectSelection(CATEGORY_A, '5', true),
      controller.updateQuoteProjectSelection(CATEGORY_A, '6', true)
    ]);
    assert.strictEqual(concurrentResults.filter(result => result.status === 'fulfilled').length, 1, 'Concurrent fifth/sixth updates allow only one winner');
    assert.strictEqual(concurrentResults.filter(result => result.status === 'rejected' && result.reason.code === 'QUOTE_PROJECT_LIMIT_REACHED').length, 1, 'Concurrent loser receives the limit conflict');
    assert.strictEqual(page.sections.quoteProjects[CATEGORY_A].length, 5, 'Concurrent updates never exceed five selections');

    setPage({ [CATEGORY_A]: ['1'], [CATEGORY_B]: ['7'] });
    forcedContentReads = [clone(page), clone(page)];
    await Promise.all([
      controller.updateQuoteProjectSelection(CATEGORY_A, '6', true),
      controller.updateQuoteProjectSelection(CATEGORY_B, '8', true)
    ]);
    assert.deepStrictEqual(page.sections.quoteProjects[CATEGORY_A], ['1', '6'], 'Concurrent update keeps menu A');
    assert.deepStrictEqual(page.sections.quoteProjects[CATEGORY_B], ['7', '8'], 'Concurrent update keeps menu B');

    setPage({ [CATEGORY_A]: ['1'] });
    const fakeResponse = { statusCode: 200, json(payload) { this.payload = payload; } };
    await controller.updateContent({ body: { sections: { hero: { title: 'stale editor' }, quoteProjects: { [CATEGORY_A]: ['stale'] } }, isVisible: true } }, fakeResponse, error => { throw error; });
    assert(capturedUpdatePipeline, 'Quote editor uses an update pipeline');
    assert.deepStrictEqual(page.sections.quoteProjects[CATEGORY_A], ['1'], 'Stale quote editor cannot overwrite project selections');

    const controllerSource = fs.readFileSync('src/controllers/quotePageController.js', 'utf8');
    const routesSource = fs.readFileSync('src/routes/index.js', 'utf8');
    const adminContentSource = fs.readFileSync('public/js/admin-content.js', 'utf8');
    const adminImagesSource = fs.readFileSync('public/js/admin-images.js', 'utf8');
    const sharedGallerySource = fs.readFileSync('public/js/project-gallery-lightbox.js', 'utf8');
    const quoteViewSource = fs.readFileSync('src/views/bao-gia.ejs', 'utf8');
    assert(controllerSource.includes('MAX_QUOTE_PROJECTS = 5'), 'Backend limit is explicit');
    assert(controllerSource.includes("code = 'QUOTE_PROJECT_LIMIT_REACHED'"), 'Backend returns a distinct limit error');
    assert(routesSource.includes("router.patch('/api/admin/quote-projects/:projectId', authenticateAdmin"), 'Selection mutation requires admin authentication');
    assert(adminContentSource.includes('data-quote-project') && adminContentSource.includes('shomeQuoteProjectReplacement'), 'Admin UI renders checkbox and replacement flow');
    assert(adminContentSource.includes('setFeedback(error.message, true)') && adminContentSource.includes("document.querySelector('[data-status]')"), 'Project API errors are rendered in the admin UI');
    assert(adminImagesSource.includes('data-quote-project-replace-cancel') && adminImagesSource.includes('data-quote-project-replace-confirm') && adminImagesSource.includes("event.key === 'Escape'"), 'Popup supports confirm, cancel and Escape close');
    assert(adminImagesSource.includes('if (!projectReplaceModal.hidden || projectReplaceResolver)'), 'Repeated popup opens cannot overwrite an active replacement flow');
    assert(sharedGallerySource.includes("if (event.key === 'Escape')"), 'Shared gallery lightbox supports Escape close');
    assert.strictEqual((quoteViewSource.match(/highlightProjects\.slice\(0, 5\)/g) || []).length, 1, 'Public quote page renders one selected project list only');
    assert(quoteViewSource.includes('id="cong-trinh-thiet-ke-moi"'), 'Public quote page keeps the active gallery section');

    const malformedResponse = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(payload) { this.payload = payload; } };
    await controller.updateAdminQuoteProject({ body: { categoryCode: CATEGORY_A, selected: 'true' }, params: { projectId: '6' } }, malformedResponse, error => { throw error; });
    assert.strictEqual(malformedResponse.statusCode, 400, 'Malformed selected flag is rejected');

    console.log('quote project selection checks passed');
  } finally {
    categoryService.getCategoryByIdOrSlug = originals.getCategory;
    projectService.getProjects = originals.getProjects;
    projectService.getProjectByIdOrSlug = originals.getProjectByIdOrSlug;
    controller.getContent = originals.getContent;
    QuotePage.updateOne = originals.updateOne;
    QuotePage.findOneAndUpdate = originals.findOneAndUpdate;
    projects.get('5').active = true;
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
