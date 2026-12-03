const QuotePage = require('../models/QuotePage');
const quotePageDefaults = require('../data/quotePageDefaults');
const categoryService = require('../services/categoryService');
const projectService = require('../services/projectService');
const navigation = require('../data/navigationData');
const quoteVideoService = require('../services/quoteVideoService');
const { getRequestToken, verifyAdminToken } = require('../middleware/auth');
const { getPageImages } = require('../services/imageService');
const { PROJECT_CATEGORY_PATHS } = require('../data/publicRoutes');

const QUOTE_CATEGORY_LABELS = {
  'tk-kt-nha-cap-4': 'Nhà cấp 4',
  'tk-kt-nha-pho': 'Nhà phố',
  'tk-kt-biet-thu': 'Biệt thự',
  'tk-kt-villa': 'Villa',
  'tk-nt-chung-cu': 'Chung cư',
  'tk-nt-nha-pho': 'Nhà phố',
  'tk-nt-biet-thu': 'Biệt thự',
  'tk-nt-van-phong': 'Văn phòng'
};

// The parent “Báo giá” navigation item is a valid public entry point too.
// Keep a stable default category for direct visits/bookmarks that do not
// include a category query or a category slug in the URL.
const DEFAULT_QUOTE_CATEGORY = 'tk-nt-chung-cu';
const MAX_QUOTE_PROJECTS = 5;
const MAX_OVERVIEW_PROJECTS = 9;
const isQuoteCategoryCode = value => /^tk-[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(String(value || ''));
const isFalseFlag = value => value === false || value === 'false' || value === 0 || value === '0';
const isPublishedProject = project => project?.status === 'published' && !isFalseFlag(project?.isPublished);
const isVisibleProject = project => !isFalseFlag(project?.isVisible);
const projectBelongsToCategory = (project, category) => {
  const categoryId = String(category?._id || '');
  const categoryCode = String(category?.code || '');
  const categorySlug = String(category?.slug || '');
  return (project?.categoryIds || []).some(categoryItem => {
    const itemId = String(categoryItem?._id || categoryItem || '');
    const itemCode = String(categoryItem?.code || '');
    const itemSlug = String(categoryItem?.slug || '');
    return (categoryId && itemId === categoryId)
      || (categoryCode && itemCode === categoryCode)
      || (categorySlug && itemSlug === categorySlug);
  });
};

class QuotePageController {
  async getContent() {
    let page = await QuotePage.findOne({ key: 'main' }).lean();
    if (!page) {
      page = await QuotePage.create({ key: 'main', sections: quotePageDefaults, isVisible: true });
      return page.toObject();
    }
    const mergeDefaults = (fallback, saved) => {
      if (Array.isArray(fallback)) return (saved || fallback).map((value, index) => mergeDefaults(fallback[index] || {}, value));
      if (fallback && typeof fallback === 'object') {
        const source = saved && typeof saved === 'object' ? saved : {};
        return Object.fromEntries(Object.keys({ ...fallback, ...source }).map(key => [key, mergeDefaults(fallback[key], source[key])]));
      }
      return saved === undefined ? fallback : saved;
    };
    const sections = mergeDefaults(quotePageDefaults, page.sections || {});
    // One-time visual asset migration for the original seed hero. Custom admin URLs are preserved.
    if (['/images/booking-luxury-interior.png', '/images/quote-apartment-hero-v1.png', '/images/quote-apartment-hero-v2.png'].includes(page.sections?.hero?.image)) {
      sections.hero.image = quotePageDefaults.hero.image;
    }
    if (page.sections?.hero?.title === 'Kiến tạo không gian sống' && page.sections?.hero?.script === 'đúng gu, đúng ngân sách') {
      sections.hero.title = quotePageDefaults.hero.title;
      sections.hero.script = quotePageDefaults.hero.script;
    }
    if (page.sections?.hero?.description === 'Shome Luxury đồng hành từ ý tưởng, thiết kế đến thi công hoàn thiện. Nhận dự toán phù hợp với nhu cầu và hiện trạng của riêng bạn.') {
      sections.hero.description = quotePageDefaults.hero.description;
    }
    const isOriginalBenefits = page.sections?.benefits?.items?.every((item, index) => item.title === [
      'Tư vấn đúng nhu cầu', 'Dự toán minh bạch', 'Xưởng sản xuất trực tiếp'
    ][index]);
    if (isOriginalBenefits) sections.benefits.items = quotePageDefaults.benefits.items;
    // Shorten the original construction promise so it stays on one line in
    // the horizontal assurance card without truncating its meaning.
    if (sections.benefits?.items?.[1]?.title === 'Thi công chuẩn chất lượng'
      && ['Đội ngũ giàu kinh nghiệm, quy trình rõ ràng', 'Đội ngũ giàu kinh nghiệm, quy trình chuẩn.'].includes(sections.benefits.items[1].description)) {
      sections.benefits.items[1].description = quotePageDefaults.benefits.items[1].description;
    }
    const isOriginalPricing = page.sections?.pricing?.title === 'Dự toán rõ ràng'
      && page.sections?.pricing?.script === 'để an tâm bắt đầu';
    if (isOriginalPricing) sections.pricing = { ...sections.pricing, ...quotePageDefaults.pricing };
    sections.pricing?.items?.forEach((item, index) => {
      if (item && item.area === '70 - 100m²') {
        item.area = '= 70 - 100m²';
      }
      const defaultImg = `/images/quote-pricing-${index + 1}.png`;
      if (!item.image || item.image.startsWith('/images/anh_san_pham_')) {
        item.image = defaultImg;
      }
    });
    if (page.sections?.constructionCta?.image === '/images/booking-luxury-interior.png') {
      sections.constructionCta = { ...sections.constructionCta, ...quotePageDefaults.constructionCta };
    }
    if (page.sections?.brandVideo?.image === '/images/booking-luxury-interior.png') {
      sections.brandVideo = { ...sections.brandVideo, ...quotePageDefaults.brandVideo };
    }
    // Update the legacy channel card to the approved brand-film link. Custom links remain untouched.
    if (page.sections?.brandVideo?.videoUrl === 'https://www.youtube.com/channel/UCcW0-8y0EMYZ381uBjcccjA') {
      sections.brandVideo = {
        ...sections.brandVideo,
        videoUrl: quotePageDefaults.brandVideo.videoUrl,
        ctaHref: quotePageDefaults.brandVideo.ctaHref
      };
    }
    // Normalize older saved brand-video titles to the current approved copy.
    const normalizedBrandVideoTitle = String(sections.brandVideo?.title || '').trim().toLowerCase();
    if (['đơn vị thiết kế & thi công nội thất hàng đầu việt nam', 'đơn vị thiết kế & thi công nội thất uy tín chất lượng'].includes(normalizedBrandVideoTitle)) {
      sections.brandVideo.title = quotePageDefaults.brandVideo.title;
    }
    if (page.sections?.completed?.title === 'Chạm vào' && page.sections?.completed?.script === 'chất lượng thực tế') {
      sections.completed = { ...sections.completed, ...quotePageDefaults.completed };
    }
    if (page.sections?.capability?.title === 'Một quy trình khép kín') {
      sections.capability = { ...sections.capability, ...quotePageDefaults.capability };
    }
    if (!sections.capability?.videoUrl) {
      sections.capability.videoUrl = quotePageDefaults.capability.videoUrl;
    }
    // Older saved quotation pages contained only three equipment cards.
    // Add the new machine card without replacing any content already managed by admin.
    if ((sections.capability?.gallery || []).length < 4) {
      sections.capability.gallery = [
        ...(sections.capability.gallery || []),
        {
          image: '/images/img-xuong-san-xuat/factory-tour-edge-banding.png',
          title: 'Máy dán cạnh tự động',
          alt: 'Máy dán cạnh tự động tại xưởng nội thất Shome Luxury',
          description: 'Hoàn thiện cạnh tấm gỗ đồng đều, sắc nét và bền đẹp.'
        }
      ];
    }
    if (JSON.stringify(sections) !== JSON.stringify(page.sections)) {
      // `quoteProjects` is managed by its own compare-and-set endpoint. Keep
      // the migration payload free of a stale default; the merge pipeline
      // below preserves the latest database value when another tab is saving.
      const sectionsToPersist = JSON.parse(JSON.stringify(sections));
      if (!Object.prototype.hasOwnProperty.call(page.sections || {}, 'quoteProjects')
        && JSON.stringify(sections.quoteProjects) === JSON.stringify(quotePageDefaults.quoteProjects)) {
        delete sectionsToPersist.quoteProjects;
      }
      const version = Number.isFinite(Number(page.__v)) ? Number(page.__v) : 0;
      const migratedPage = await QuotePage.findOneAndUpdate(
        { _id: page._id, __v: version },
        [
          {
            $set: {
              sections: {
                $mergeObjects: [
                  { $literal: sectionsToPersist },
                  { quoteProjects: { $ifNull: ['$sections.quoteProjects', { $literal: sectionsToPersist.quoteProjects || {} }] } }
                ]
              }
            }
          },
          { $set: { __v: { $add: [{ $ifNull: ['$__v', 0] }, 1] } } }
        ],
        { new: true }
      ).lean();
      if (migratedPage) {
        page = migratedPage;
      } else {
        const currentPage = await QuotePage.findById(page._id).lean();
        if (currentPage) page = currentPage;
      }
    }
    return page;
  }

  async hydrateCategories(sections) {
    const configured = (sections.categories?.items || []).filter(item => item.isVisible !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
    return Promise.all(configured.map(async item => {
      const category = await categoryService.getCategoryByIdOrSlug(item.categoryCode);
      if (!category) return null;
      const highlighted = await projectService.getProjects({
        category: category._id.toString(),
        isHighlight: true,
        isVisible: true,
        limit: 4,
        sort: 'highlight'
      });
      return { ...item, category, href: PROJECT_CATEGORY_PATHS[category.code] || '/thiet-ke-cong-trinh', projects: highlighted.projects.slice(0, 4) };
    })).then(items => items.filter(Boolean));
  }

  async getHighlightedProjects(categorySlug = 'tk-nt-chung-cu', sections = {}) {
    const targetCategory = categorySlug || 'tk-nt-chung-cu';
    const desktopProjectLimit = MAX_QUOTE_PROJECTS;

    // A quotation child menu can explicitly choose its own projects. The
    // array order is the display order and an empty array is intentional: it
    // means the administrator has chosen to show no projects for that menu.
    const configuredProjectIds = sections?.quoteProjects?.[targetCategory];
    if (Array.isArray(configuredProjectIds)) {
      const category = await categoryService.getCategoryByIdOrSlug(targetCategory);
      const available = await projectService.getProjects({
        category: targetCategory,
        status: 'published',
        isVisible: true,
        limit: 1000,
        sort: 'order',
        compact: false
      });
      const byId = new Map((available.projects || []).map(project => [String(project._id), project]));
      const missingConfiguredProjects = await Promise.all(configuredProjectIds
        .filter(id => !byId.has(String(id)))
        .map(id => projectService.getProjectByIdOrSlug(String(id), { includeHidden: false })));
      missingConfiguredProjects
        .filter(project => isPublishedProject(project) && isVisibleProject(project) && projectBelongsToCategory(project, category || { code: targetCategory }))
        .forEach(project => byId.set(String(project._id), project));
      return configuredProjectIds
        .map(id => byId.get(String(id)))
        .filter(Boolean)
        .slice(0, MAX_QUOTE_PROJECTS);
    }

    const highlighted = await projectService.getProjects({
      category: targetCategory,
      isHighlight: true,
      limit: MAX_QUOTE_PROJECTS,
      sort: 'highlight'
    });
    let projects = highlighted.projects || [];
    if (projects.length < desktopProjectLimit) {
      const more = await projectService.getProjects({
        category: targetCategory,
        excludeIds: projects.map(p => p._id),
        limit: desktopProjectLimit - projects.length,
        sort: 'newest'
      });
      projects = [...projects, ...(more.projects || [])];
    }
    return projects.slice(0, desktopProjectLimit);
  }

  async getOverviewProjects(categoryCode = DEFAULT_QUOTE_CATEGORY) {
    const result = await projectService.getProjects({
      category: categoryCode,
      status: 'published',
      isVisible: true,
      limit: MAX_OVERVIEW_PROJECTS,
      sort: 'order',
      compact: false
    });
    return (result.projects || []).slice(0, MAX_OVERVIEW_PROJECTS);
  }

  async getLegacyQuoteProjectIds(categoryCode) {
    const highlighted = await projectService.getProjects({
      category: categoryCode,
      isHighlight: true,
      isVisible: true,
      limit: MAX_QUOTE_PROJECTS,
      sort: 'highlight'
    });
    return (highlighted.projects || []).slice(0, MAX_QUOTE_PROJECTS).map(project => String(project._id));
  }

  async getQuoteProjectSelection(categoryCode) {
    const category = await categoryService.getCategoryByIdOrSlug(categoryCode);
    if (!category || !isQuoteCategoryCode(category.code)) {
      throw Object.assign(new Error('Menu báo giá không hợp lệ.'), { status: 400 });
    }

    const page = await this.getContent();
    const hasConfiguredSelection = page.sections?.quoteProjects
      && Object.prototype.hasOwnProperty.call(page.sections.quoteProjects, category.code);
    const configured = page.sections?.quoteProjects?.[category.code];
    const selectedIds = hasConfiguredSelection
      ? (Array.isArray(configured) ? configured.map(String).slice(0, MAX_QUOTE_PROJECTS) : [])
      : await this.getLegacyQuoteProjectIds(category.code);
    const available = await projectService.getProjects({
      category: category.code,
      status: 'published',
      isVisible: true,
      limit: 1000,
      sort: 'order',
      compact: false
    });
    const byId = new Map((available.projects || []).map(project => [String(project._id), project]));
    const missingConfiguredProjects = await Promise.all(selectedIds
      .filter(id => !byId.has(String(id)))
      .map(id => projectService.getProjectByIdOrSlug(String(id), { includeHidden: false })));
    missingConfiguredProjects
      .filter(project => isPublishedProject(project) && isVisibleProject(project) && projectBelongsToCategory(project, category))
      .forEach(project => byId.set(String(project._id), project));
    const selectedProjects = selectedIds.map(id => byId.get(id)).filter(Boolean);
    return {
      categoryCode: category.code,
      categoryName: category.name,
      max: MAX_QUOTE_PROJECTS,
      selectedIds: selectedProjects.map(project => String(project._id)),
      selectedProjects: selectedProjects.map(project => ({ _id: project._id, title: project.title }))
    };
  }

  async updateQuoteProjectSelection(categoryCode, projectId, selected, replacementId = null) {
    const category = await categoryService.getCategoryByIdOrSlug(categoryCode);
    if (!category || !isQuoteCategoryCode(category.code)) {
      throw Object.assign(new Error('Menu báo giá không hợp lệ.'), { status: 400 });
    }
    const normalizedProjectId = String(projectId || '').trim();
    if (!normalizedProjectId) {
      throw Object.assign(new Error('Công trình cần chọn không hợp lệ.'), { status: 400 });
    }
    const available = await projectService.getProjects({
      category: category.code,
      status: 'published',
      isVisible: true,
      limit: 1000,
      sort: 'order',
      compact: false
    });
    const availableIds = new Set((available.projects || []).map(project => String(project._id)));
    if (selected && !availableIds.has(normalizedProjectId)) {
      const project = await projectService.getProjectByIdOrSlug(normalizedProjectId, { includeHidden: true });
      let message = '';
      if (!project) {
        message = 'Công trình không tồn tại hoặc đã bị xóa.';
      } else if (!isPublishedProject(project)) {
        message = 'Công trình chưa được xuất bản. Hãy xuất bản công trình trước khi chọn vào báo giá.';
      } else if (!isVisibleProject(project)) {
        message = 'Công trình đã xuất bản nhưng đang bị ẩn ngoài trang. Hãy bật “Hiển thị ngoài trang” trước khi chọn.';
      } else if (!projectBelongsToCategory(project, category)) {
        message = 'Công trình đã xuất bản nhưng không thuộc menu báo giá này.';
      }
      if (message) {
        throw Object.assign(new Error(message), { status: 400, code: 'QUOTE_PROJECT_NOT_AVAILABLE' });
      }
      // The list query can miss a valid legacy record when its category or
      // visibility field is stored in an older representation. Direct
      // eligibility validation above is authoritative for this mutation.
      availableIds.add(normalizedProjectId);
    }

    // Optimistic compare-and-set prevents two tabs from losing each other's
    // choices. A request that observes a changed document retries against the
    // newest list, while the limit check is performed again on every retry.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const page = await this.getContent();
      const quoteProjects = page.sections?.quoteProjects && typeof page.sections.quoteProjects === 'object'
        ? { ...page.sections.quoteProjects }
        : {};
      const hasConfiguredSelection = Object.prototype.hasOwnProperty.call(quoteProjects, category.code);
      let selectedIds = hasConfiguredSelection
        ? (Array.isArray(quoteProjects[category.code]) ? [...new Set(quoteProjects[category.code].map(String))] : [])
        : await this.getLegacyQuoteProjectIds(category.code);

      const missingSelectedProjects = await Promise.all(selectedIds
        .filter(id => !availableIds.has(String(id)))
        .map(id => projectService.getProjectByIdOrSlug(String(id), { includeHidden: false })));
      missingSelectedProjects
        .filter(project => isPublishedProject(project) && isVisibleProject(project) && projectBelongsToCategory(project, category))
        .forEach(project => availableIds.add(String(project._id)));

      // Remove deleted, hidden, unpublished, or re-categorized projects from
      // the working set so stale IDs cannot consume one of the five slots.
      selectedIds = selectedIds.filter(id => availableIds.has(id)).slice(0, MAX_QUOTE_PROJECTS);
      const currentIndex = selectedIds.indexOf(normalizedProjectId);
      if (selected) {
        if (currentIndex !== -1) return this.getQuoteProjectSelection(category.code);
        if (selectedIds.length >= MAX_QUOTE_PROJECTS) {
          const replacement = String(replacementId || '').trim();
          if (!replacement || !selectedIds.includes(replacement)) {
            const error = Object.assign(new Error(`Mỗi menu báo giá chỉ được chọn tối đa ${MAX_QUOTE_PROJECTS} công trình.`), { status: 409 });
            error.code = 'QUOTE_PROJECT_LIMIT_REACHED';
            error.data = await this.getQuoteProjectSelection(category.code);
            throw error;
          }
          selectedIds = selectedIds.filter(id => id !== replacement);
        }
        selectedIds.push(normalizedProjectId);
      } else if (currentIndex !== -1) {
        selectedIds.splice(currentIndex, 1);
      }

      const version = Number.isFinite(Number(page.__v)) ? Number(page.__v) : 0;
      const selectionPath = `sections.quoteProjects.${category.code}`;
      const updated = await QuotePage.findOneAndUpdate(
        { _id: page._id, __v: version },
        { $set: { [selectionPath]: selectedIds.slice(0, MAX_QUOTE_PROJECTS) }, $inc: { __v: 1 } },
        { new: true, runValidators: true }
      ).lean();
      if (updated) return this.getQuoteProjectSelection(category.code);
    }

    throw Object.assign(new Error('Dữ liệu vừa được cập nhật ở tab khác. Vui lòng tải lại rồi thử lại.'), { status: 409, code: 'QUOTE_PROJECT_CONFLICT' });
  }

  async renderPage(req, res, next) {
    try {
      const quotePage = await this.getContent();
      if (!quotePage.isVisible) return res.status(404).render('404', { title: 'Không tìm thấy trang | SHOME LUXURY', navigation });
      const rawCategory = (req.routeCategory || req.query.category || DEFAULT_QUOTE_CATEGORY).trim();
      const selectedCategory = rawCategory ? await categoryService.getCategoryByIdOrSlug(rawCategory) : null;
      if (!selectedCategory) {
        return res.redirect('/');
      }
      const sections = quotePage.sections || quotePageDefaults;
      const categoryCode = selectedCategory?.code || rawCategory;
      const [highlightProjects, overviewProjects] = await Promise.all([
        this.getHighlightedProjects(categoryCode, sections),
        this.getOverviewProjects(categoryCode)
      ]);
      const selectedName = selectedCategory?.name?.replace(/^Thiết kế\s+/i, '') || '';
      const isInterior = /^nội thất\b/i.test(selectedName);
      const quoteTitle = `${selectedName.replace(/^(nội thất|kiến trúc)\s+/i, '')} trọn gói`;
      const quoteScript = isInterior ? 'Nội thất' : 'Kiến trúc';
      const categoryLabel = QUOTE_CATEGORY_LABELS[categoryCode];
      // The project sections show the leaf menu name, rather than a fixed
      // apartment label, for every selected quotation category.
      const featuredCategoryNameRaw = selectedName
        .replace(/^(nội thất|kiến trúc)\s+/i, '')
        .trim();
      const featuredCategoryName = featuredCategoryNameRaw.charAt(0).toLocaleUpperCase('vi-VN')
        + featuredCategoryNameRaw.slice(1) || categoryLabel || 'Chung cư';
      const dynamicCategoryName = categoryLabel || featuredCategoryName;
      const quotePricingTitle = `Thiết kế thi công ${quoteScript.toLowerCase()}`;
      // A category can opt into its own image slot without changing the
      // existing QuotePage content model. When no subpage override exists,
      // imageService falls back to the current shared quote slot.
      // Image overrides are keyed by the stable category code. The public URL
      // may use the human-readable hierarchical slug instead.
      const quoteImages = await getPageImages('quote', selectedCategory?.code || rawCategory);
      const customizedCompletedVideosData = await quoteVideoService.getPublicVideosData(rawCategory);
      return res.render('bao-gia', {
        title: `${selectedCategory?.name ? `Báo giá ${selectedCategory.name.toLowerCase()}` : 'Báo giá thiết kế & thi công'} | SHOME LUXURY`,
        navigation,
        sections,
        highlightProjects,
        overviewProjects,
        selectedCategory,
        categoryQuery: rawCategory,
        quoteTitle,
        quoteScript,
        featuredCategoryName: dynamicCategoryName,
        quotePricingTitle,
        completedVideosData: customizedCompletedVideosData,
        quoteImages
      });
    } catch (error) { next(error); }
  }

  renderAdminLoginPage(req, res) {
    const token = getRequestToken(req);
    if (token) {
      try {
        verifyAdminToken(token);
        return res.redirect('/admin/images');
      } catch (error) {
        // Token invalid/expired, render login
      }
    }
    return res.render('admin-bao-gia', { title: 'Đăng nhập quản trị | SHOME LUXURY', isAuthenticated: false });
  }

  renderAdminPage(req, res) {
    return res.render('admin-bao-gia', { title: 'Quản trị Báo giá | SHOME LUXURY', isAuthenticated: true });
  }

  async getPublicContent(req, res, next) {
    try { return res.json({ success: true, data: await this.getContent() }); } catch (error) { next(error); }
  }

  async getAdminQuoteProjects(req, res, next) {
    try {
      return res.json({ success: true, data: await this.getQuoteProjectSelection(req.query.categoryCode) });
    } catch (error) { next(error); }
  }

  async updateAdminQuoteProject(req, res, next) {
    try {
      if (typeof req.body?.selected !== 'boolean') {
        return res.status(400).json({ success: false, message: 'Trạng thái chọn công trình không hợp lệ.' });
      }
      const data = await this.updateQuoteProjectSelection(
        req.body?.categoryCode,
        req.params.projectId,
        req.body.selected,
        req.body?.replacementId
      );
      return res.json({ success: true, data });
    } catch (error) {
      if (error.code === 'QUOTE_PROJECT_LIMIT_REACHED') {
        return res.status(409).json({ success: false, code: error.code, message: error.message, data: error.data });
      }
      next(error);
    }
  }

  async updateContent(req, res, next) {
    try {
      const incomingSections = req.body.sections || req.body;
      // The quote editor does not edit project selection. Preserve the latest
      // server-side selection so a stale editor tab cannot overwrite a
      // checkbox update made from the project manager.
      const page = await QuotePage.findOneAndUpdate(
        { key: 'main' },
        [
          {
            $set: {
              sections: {
                $mergeObjects: [
                  { $literal: incomingSections },
                  { quoteProjects: { $ifNull: ['$sections.quoteProjects', { $literal: incomingSections.quoteProjects || {} }] } }
                ]
              },
              isVisible: req.body.isVisible !== false
            }
          }
        ],
        { new: true, upsert: true, runValidators: true }
      );
      const sections = page.sections || incomingSections;

      // Sync custom pricing images to HomeImage slots if present
      if (sections?.pricing?.items && Array.isArray(sections.pricing.items)) {
        try {
          const HomeImage = require('../models/HomeImage');
          for (let i = 0; i < Math.min(3, sections.pricing.items.length); i++) {
            const item = sections.pricing.items[i];
            const slotKey = `quote_pricing_image_${i + 1}`;
            if (item?.image && !item.image.startsWith('/images/anh_san_pham_')) {
              await HomeImage.findOneAndUpdate(
                { image_key: slotKey },
                { $set: { page_key: 'quote', section_key: 'pricing', image_url: item.image } },
                { upsert: true }
              );
            }
          }
        } catch (syncErr) {
          console.error('[Sync QuotePage pricing images error]', syncErr.message);
        }
      }

      return res.json({ success: true, data: page });
    } catch (error) { next(error); }
  }
}

module.exports = new QuotePageController();
