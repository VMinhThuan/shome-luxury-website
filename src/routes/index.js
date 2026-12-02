const express = require("express");
const router = express.Router();
const homeController = require("../controllers/homeController");
const recruitmentController = require("../controllers/recruitmentController");
const uploadController = require("../controllers/uploadController");
const categoryController = require("../controllers/categoryController");
const projectController = require("../controllers/projectController");
const constructionVideoController = require('../controllers/constructionVideoController');
const quoteVideoController = require('../controllers/quoteVideoController');
const constructionGalleryController = require('../controllers/constructionGalleryController');
const projectShowcaseController = require("../controllers/projectShowcaseController");
const authController = require("../controllers/authController");
const quotePageController = require("../controllers/quotePageController");
const homeImageController = require('../controllers/homeImageController');
const contentController = require('../controllers/contentController');
const consultationController = require('../controllers/consultationController');
const { consultationRateLimit } = require('../middleware/consultationRateLimit');
const navigationData = require('../data/navigationData');
const {
  PROJECT_CATEGORY_PATHS,
  LEGACY_VERBOSE_PROJECT_CATEGORY_PATHS,
  CONSTRUCTION_CATEGORY_PATHS,
  QUOTE_CATEGORY_PATHS,
  LEGACY_PROJECT_CATEGORY_PATHS,
  LEGACY_CONSTRUCTION_CATEGORY_PATHS,
  PREVIOUS_CONSTRUCTION_CATEGORY_PATHS,
  LEGACY_QUOTE_CATEGORY_PATHS
} = require('../data/publicRoutes');
const { authenticateAdmin, requireAdminPage } = require("../middleware/auth");

const QUOTE_ROUTE_CATEGORY_CODES = [
  ...Object.entries(QUOTE_CATEGORY_PATHS),
  ...Object.entries(LEGACY_QUOTE_CATEGORY_PATHS)
].reduce((routes, [categoryCode, path]) => {
  routes[path.replace(/^\/bao-gia\//, '')] = categoryCode;
  return routes;
}, {});

// Admin Routes (Unified under /admin/*, server-authenticated, no subdomain needed)
router.get(["/admin", "/admin/"], requireAdminPage, (req, res) => res.redirect('/admin/images'));
router.get("/admin/login", quotePageController.renderAdminLoginPage.bind(quotePageController));
router.get("/admin/images", requireAdminPage, (req, res) => res.render('admin-images', {
  title: 'Quản lý ảnh & công trình | SHOME LUXURY',
  navigation: navigationData,
  initialContent: ['careers', 'articles'].includes(String(req.query.content || ''))
    ? String(req.query.content)
    : null
}));
const unifiedProjectRedirect = (req, res, category) => {
  const query = new URLSearchParams({ page: `subpage:${category}` });
  if (req.query.edit) query.set('edit', String(req.query.edit));
  return res.redirect(`/admin/images?${query.toString()}`);
};
router.get("/admin/thiet-ke-cong-trinh", requireAdminPage, (req, res) => unifiedProjectRedirect(req, res, 'thiet-ke-cong-trinh'));
router.get("/admin/thi-cong-cong-trinh", requireAdminPage, (req, res) => unifiedProjectRedirect(req, res, 'thi-cong-cong-trinh'));
router.get("/admin/projects", requireAdminPage, (req, res) => {
  const isConstruction = req.query.type === 'thi-cong' || req.query.type === 'thi-cong-cong-trinh';
  return unifiedProjectRedirect(req, res, isConstruction ? 'thi-cong-cong-trinh' : 'thiet-ke-cong-trinh');
});
router.get("/admin/bao-gia", requireAdminPage, quotePageController.renderAdminPage.bind(quotePageController));
router.get("/admin/videos", requireAdminPage, (req, res) => res.render('admin-videos', {
  title: 'Quản lý video YouTube | SHOME LUXURY',
  navigation: navigationData
}));
router.get("/admin/content", requireAdminPage, (req, res) => res.redirect('/admin/images'));
router.get("/admin/content/:module", requireAdminPage, (req, res, next) => {
  if (['design-projects', 'construction-projects'].includes(req.params.module)) {
    return unifiedProjectRedirect(req, res, req.params.module === 'construction-projects' ? 'thi-cong-cong-trinh' : 'thiet-ke-cong-trinh');
  }
  return contentController.renderPage(req, res, next);
});

// Page Routes - Homepage, Workshop & Recruitment
router.get("/", homeController.getHomePage);
router.get("/xuong-san-xuat", homeController.getFactoryPage);
router.get("/dat-lich-tu-van", homeController.getBookingPage);
router.get("/dat-lich-ngay", (req, res) => res.redirect(301, "/dat-lich-tu-van"));
router.get("/ho-so-nang-luc", homeController.getCompanyProfilePage);
router.get("/bao-gia", quotePageController.renderPage.bind(quotePageController));
router.get("/bao-gia/:parentSlug/:categorySlug", (req, res, next) => {
  // Keep the public URL hierarchical, but resolve the child menu to its
  // stable category code before rendering dynamic titles and projects.
  const routeKey = `${req.params.parentSlug}/${req.params.categorySlug}`;
  // Express exposes req.query through a getter; mutating that object is not
  // reliable across middleware. Pass the resolved value explicitly instead.
  req.routeCategory = QUOTE_ROUTE_CATEGORY_CODES[routeKey] || req.params.categorySlug;
  return quotePageController.renderPage(req, res, next);
});
router.get("/tin-tuc", homeController.getNewsPage);
router.get("/tin-tuc/:id", homeController.getNewsDetailPage);
router.get("/tin-tuc-chi-tiet/:id", homeController.getNewsDetailPage);
router.get("/tuyen-dung", recruitmentController.getRecruitmentPage);
router.get("/tuyen-dung/:id", recruitmentController.getRecruitmentPage);

// Frontend Page Routes - Public Showcase & Category Pages
const createShowcaseHandler = (categoryCode) => (req, res, next) => {
  req.params.categoryCode = categoryCode;
  return projectShowcaseController.renderShowcasePage(req, res, next);
};

// Overview Showcase Route
router.get("/thiet-ke-cong-trinh", createShowcaseHandler("thiet-ke-cong-trinh"));

// Architecture Showcase Routes. The legacy paths remain supported so old
// bookmarks and search results do not break after the canonical slug change.
router.get("/thiet-ke-kien-truc", createShowcaseHandler("thiet-ke-kien-truc"));
Object.entries(PROJECT_CATEGORY_PATHS).filter(([code]) => code.startsWith('tk-kt-')).forEach(([code, path]) => {
  router.get(path, createShowcaseHandler(code));
  router.get(LEGACY_VERBOSE_PROJECT_CATEGORY_PATHS[code], (req, res) => res.redirect(301, path));
  router.get(LEGACY_PROJECT_CATEGORY_PATHS[code], createShowcaseHandler(code));
});

// Interior Showcase Routes
router.get("/thiet-ke-noi-that", createShowcaseHandler("thiet-ke-noi-that"));
Object.entries(PROJECT_CATEGORY_PATHS).filter(([code]) => code.startsWith('tk-nt-')).forEach(([code, path]) => {
  router.get(path, createShowcaseHandler(code));
  router.get(LEGACY_PROJECT_CATEGORY_PATHS[code], createShowcaseHandler(code));
});

// Construction Route
router.get("/thi-cong-cong-trinh", createShowcaseHandler("thi-cong-cong-trinh"));
Object.entries(CONSTRUCTION_CATEGORY_PATHS).forEach(([code, path]) => {
  router.get(path, createShowcaseHandler(code));
  const previousPath = PREVIOUS_CONSTRUCTION_CATEGORY_PATHS[code];
  if (previousPath) router.get(previousPath, (req, res) => res.redirect(301, path));
  router.get(LEGACY_CONSTRUCTION_CATEGORY_PATHS[code], createShowcaseHandler(code));
});

// Project Detail Page Routes (support both /cong-trinh/:slug and /san-pham/:slug)
router.get("/cong-trinh/:slug", projectShowcaseController.renderDetailPage.bind(projectShowcaseController));
router.get("/san-pham/:slug", projectShowcaseController.renderDetailPage.bind(projectShowcaseController));

// Auth Route
router.post("/api/auth/login", authController.login.bind(authController));
router.post("/api/auth/logout", authController.logout.bind(authController));

// Public Category API Endpoints
router.get("/api/categories", categoryController.getCategories.bind(categoryController));
router.get("/api/categories/:idOrSlug", categoryController.getCategoryByIdOrSlug.bind(categoryController));

// Admin Category CRUD API Endpoints
router.post("/api/admin/categories", authenticateAdmin, categoryController.createCategory.bind(categoryController));
router.put("/api/admin/categories/:id", authenticateAdmin, categoryController.updateCategory.bind(categoryController));
router.delete("/api/admin/categories/:id", authenticateAdmin, categoryController.deleteCategory.bind(categoryController));

// Public Project API Endpoints (Search, Pagination, Descendant Filtering, Status & Featured Filtering, Sorting)
router.get("/api/projects", projectController.getProjects.bind(projectController));
router.get("/api/projects/:idOrSlug", projectController.getProjectByIdOrSlug.bind(projectController));
router.get("/api/admin/projects", authenticateAdmin, projectController.getAdminProjects.bind(projectController));
router.get('/api/admin/content/:module', authenticateAdmin, contentController.listModule);
router.get('/api/admin/content/:module/:id', authenticateAdmin, contentController.getModuleItem);
router.post('/api/admin/content/:module', authenticateAdmin, contentController.createModule);
router.put('/api/admin/content/:module/:id', authenticateAdmin, contentController.updateModule);
router.patch('/api/admin/content/:module/:id', authenticateAdmin, contentController.updateModule);
router.delete('/api/admin/content/:module/:id', authenticateAdmin, contentController.deleteModule);
router.post('/api/admin/content/:module/:id/publish', authenticateAdmin, contentController.setPublication);
router.post('/api/admin/content/:module/:id/duplicate', authenticateAdmin, contentController.duplicateModule);

// Stable module-specific aliases for integrations and future clients.
const contentAlias = module => (req, res, next) => {
  req.params.module = module;
  return next();
};
['design-projects', 'construction-projects', 'careers', 'articles'].forEach(module => {
  router.get(`/api/admin/${module}`, authenticateAdmin, contentAlias(module), contentController.listModule);
  router.get(`/api/admin/${module}/:id`, authenticateAdmin, contentAlias(module), contentController.getModuleItem);
  router.post(`/api/admin/${module}`, authenticateAdmin, contentAlias(module), contentController.createModule);
  router.put(`/api/admin/${module}/:id`, authenticateAdmin, contentAlias(module), contentController.updateModule);
  router.patch(`/api/admin/${module}/:id`, authenticateAdmin, contentAlias(module), contentController.updateModule);
  router.delete(`/api/admin/${module}/:id`, authenticateAdmin, contentAlias(module), contentController.deleteModule);
  router.post(`/api/admin/${module}/:id/publish`, authenticateAdmin, contentAlias(module), contentController.setPublication);
  router.post(`/api/admin/${module}/:id/duplicate`, authenticateAdmin, contentAlias(module), contentController.duplicateModule);
});
router.get('/api/construction-videos', constructionVideoController.getVideos.bind(constructionVideoController));
router.get('/api/construction-galleries', constructionGalleryController.getPublic);
router.get('/api/admin/construction-videos', authenticateAdmin, constructionVideoController.getAdminVideos.bind(constructionVideoController));
router.get('/api/admin/quote-videos', authenticateAdmin, quoteVideoController.getAdminVideos.bind(quoteVideoController));
router.put('/api/admin/quote-videos/:videoIndex', authenticateAdmin, quoteVideoController.updateVideo.bind(quoteVideoController));
router.delete('/api/admin/quote-videos/:videoIndex', authenticateAdmin, quoteVideoController.resetVideo.bind(quoteVideoController));
router.patch('/api/admin/quote-videos/:videoIndex/mobile', authenticateAdmin, quoteVideoController.updateMobileVisibility.bind(quoteVideoController));
router.get('/api/admin/construction-galleries', authenticateAdmin, constructionGalleryController.getAdmin);
router.post('/api/admin/construction-galleries/:pageKey/:sectionKey', authenticateAdmin, constructionGalleryController.uploadMiddleware, constructionGalleryController.uploadImages);
router.get('/api/admin/construction-galleries/:pageKey/:sectionKey/:imageId/download', authenticateAdmin, constructionGalleryController.downloadImage);
router.delete('/api/admin/construction-galleries/:pageKey/:sectionKey', authenticateAdmin, constructionGalleryController.removeAllImages);
router.delete('/api/admin/construction-galleries/:pageKey/:sectionKey/:imageId', authenticateAdmin, constructionGalleryController.removeImage);
router.get("/api/quote-page", quotePageController.getPublicContent.bind(quotePageController));
router.get('/api/admin/quote-projects', authenticateAdmin, quotePageController.getAdminQuoteProjects.bind(quotePageController));
router.patch('/api/admin/quote-projects/:projectId', authenticateAdmin, quotePageController.updateAdminQuoteProject.bind(quotePageController));
router.put("/api/admin/quote-page", authenticateAdmin, quotePageController.updateContent.bind(quotePageController));
router.get('/api/home-images', homeImageController.getPublicImages);
router.get('/api/admin/home-images', authenticateAdmin, homeImageController.getAdminImages);
router.get('/api/admin/home-images/:imageKey/download', authenticateAdmin, homeImageController.downloadImage);
router.post('/api/admin/home-images/preview', authenticateAdmin, homeImageController.uploadMiddleware, homeImageController.previewImage);
router.put('/api/admin/home-images/:imageKey/mode', authenticateAdmin, homeImageController.setImageMode);
router.put('/api/admin/home-images/:imageKey', authenticateAdmin, homeImageController.uploadMiddleware, homeImageController.updateImage);
router.delete('/api/admin/home-images/:imageKey', authenticateAdmin, homeImageController.deleteImage);

// Admin Project CRUD & Gallery API Endpoints
router.post("/api/admin/projects", authenticateAdmin, projectController.createProject.bind(projectController));
router.put("/api/admin/projects/:id", authenticateAdmin, projectController.updateProject.bind(projectController));
router.delete("/api/admin/projects/:id", authenticateAdmin, projectController.deleteProject.bind(projectController));
router.put("/api/admin/projects/:id/thumbnail", authenticateAdmin, projectController.updateThumbnail.bind(projectController));
router.post("/api/admin/projects/:id/gallery", authenticateAdmin, projectController.addToGallery.bind(projectController));
router.post("/api/admin/projects/:id/gallery/upload", authenticateAdmin, uploadController.uploadGalleryBatchMiddleware, uploadController.uploadProjectGalleryBatch);
router.delete("/api/admin/projects/:id/gallery/all", authenticateAdmin, projectController.removeAllFromGallery.bind(projectController));
router.put("/api/admin/projects/:id/gallery", authenticateAdmin, projectController.reorderGallery.bind(projectController));
router.delete("/api/admin/projects/:id/gallery", authenticateAdmin, projectController.removeFromGallery.bind(projectController));
router.post('/api/admin/construction-videos', authenticateAdmin, constructionVideoController.createVideo.bind(constructionVideoController));
router.put('/api/admin/construction-videos/:id', authenticateAdmin, constructionVideoController.updateVideo.bind(constructionVideoController));
router.delete('/api/admin/construction-videos/:id', authenticateAdmin, constructionVideoController.deleteVideo.bind(constructionVideoController));

// Backend API Routes for Recruitment Data
router.get("/api/recruitment", recruitmentController.getAllJobsApi);
router.get("/api/recruitment/:id", recruitmentController.getJobByIdApi);
router.get("/api/jobs", recruitmentController.getAllJobsApi);
router.get("/api/jobs/:id", recruitmentController.getJobByIdApi);
router.get('/api/articles', contentController.getPublicArticles);
router.get('/api/articles/:id', contentController.getPublicArticle);
router.get('/api/careers', contentController.getPublicCareers);
router.get('/api/careers/:id', contentController.getPublicCareer);

// Cloudinary Image Upload Endpoints (POST /api/upload & POST /api/recruitment/upload)
router.post("/api/upload", authenticateAdmin, uploadController.uploadSingleMiddleware, uploadController.handleImageUpload);
router.post("/api/recruitment/upload", authenticateAdmin, uploadController.uploadSingleMiddleware, uploadController.handleImageUpload);

// Public consultation/contact submission. All customer-facing forms use this
// endpoint so validation, anti-spam checks and SMTP delivery stay consistent.
router.post("/api/contact", consultationRateLimit, consultationController.submit);

module.exports = router;
