import assert from "node:assert/strict";
import { access, readFile, readdir, mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

async function readProjectFile(relativePath) {
  return readFile(new URL(`../${relativePath}`, import.meta.url), "utf8");
}

test("publication image fit defaults, overrides and validation work for Markdown news and tenders", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "publication-image-fit-"));
  try {
    for (const directory of ["scripts", "app/data", "content/aktualnosci", "content/zapytania-ofertowe"]) {
      await mkdir(path.join(root, directory), { recursive: true });
    }
    const script = path.join(root, "scripts/generate-content-posts.mjs");
    await writeFile(script, await readProjectFile("scripts/generate-content-posts.mjs"));
    for (const kind of ["aktualnosci", "zapytania-ofertowe"]) {
      for (const fit of ["default", "contain", "cover"]) {
        await writeFile(path.join(root, `content/${kind}/${fit}.md`), `---\ntitle: ${kind}-${fit}\ndate: 2026-09-24\nimage: /media/example.png\n${fit === "default" ? "" : `imageFit: ${fit}\n`}---\n\nExample content.`);
      }
    }
    execFileSync(process.execPath, [script], { cwd: root, stdio: "pipe" });
    const posts = JSON.parse(await readFile(path.join(root, "app/data/generated-posts.json"), "utf8"));
    assert.equal(posts.length, 6);
    for (const post of posts) {
      assert.equal(post.imageFit, post.title.endsWith("-cover") ? "cover" : "contain");
      assert.equal(post.date, "2026-09-24T00:00:00");
    }
    await writeFile(path.join(root, "content/zapytania-ofertowe/with-time.md"), "---\ntitle: With time\ndate: 2026-09-24\ntime: 15:54:26\n---\n\nTimed tender.");
    execFileSync(process.execPath, [script], { cwd: root, stdio: "pipe" });
    const timedPosts = JSON.parse(await readFile(path.join(root, "app/data/generated-posts.json"), "utf8"));
    assert.equal(timedPosts[0].date, "2026-09-24T15:54:26");
    await writeFile(path.join(root, "content/zapytania-ofertowe/with-time.md"), "---\ntitle: Invalid time\ndate: 2026-09-24\ntime: 25:00:00\n---\n\nInvalid time.");
    assert.throws(() => execFileSync(process.execPath, [script], { cwd: root, stdio: "pipe" }), /godzina/);
    await rm(path.join(root, "content/zapytania-ofertowe/with-time.md"));
    await writeFile(path.join(root, "content/aktualnosci/invalid.md"), "---\ntitle: Invalid\ndate: 2026-09-24\nimageFit: stretch\n---\n\nInvalid fit.");
    assert.throws(() => execFileSync(process.execPath, [script], { cwd: root, stdio: "pipe" }), /imageFit/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("publication image fit reaches archive and article renderers and admin forms", async () => {
  for (const file of ["app/aktualnosci/page.tsx", "app/zapytania-ofertowe/page.tsx"]) {
    assert.match(await readProjectFile(file), /image, imageFit/);
  }
  for (const file of ["app/components/NewsArchive.tsx", "app/aktualnosci/[slug]/page.tsx", "app/page.tsx"]) {
    assert.match(await readProjectFile(file), /objectFit: post.imageFit/);
  }
  for (const file of ["app/admin/publikacje/PublicationForm.tsx", "app/admin/publikacje/ManagedPostsManager.tsx"]) {
    assert.match(await readProjectFile(file), /name="imageFit"/);
  }
  for (const file of ["app/api/admin/managed-posts/route.ts", "app/api/admin/managed-posts/[id]/route.ts"]) {
    assert.match(await readProjectFile(file), /form.get\("imageFit"\)/);
  }
});

test("publication editor uses consistent Markdown formatting without raw HTML tags", async () => {
  const editor = await readProjectFile("app/admin/publikacje/MarkdownEditor.tsx");
  assert.match(editor, /toggleInline\("\*\*"\)/);
  assert.match(editor, /toggleInline\("_"\)/);
  assert.match(editor, /aria-label="Rozmiar czcionki"/);
  assert.match(editor, /setFontSize/);
  assert.match(editor, /setSelectionRange/);
  assert.doesNotMatch(editor, /<\$\{tag\}>/);
  for (const file of ["app/admin/publikacje/PublicationForm.tsx", "app/admin/publikacje/ManagedPostsManager.tsx"]) {
    assert.match(await readProjectFile(file), /<MarkdownEditor/);
  }
  assert.doesNotMatch(await readProjectFile("app/admin/publikacje/PublicationForm.tsx"), /dangerouslySetInnerHTML/);
  const backend = await readProjectFile("app/lib/managed-posts.ts");
  assert.match(backend, /normalizePublicationMarkdown\(input.content\)/);
  assert.match(backend, /"\*\*\$1\*\*"/);
  const renderer = await readProjectFile("app/lib/inlineMarkdown.tsx");
  assert.match(renderer, /<em key=/);
  assert.match(renderer, /inline-text-\$\{fontSize\}/);
  const article = await readProjectFile("app/components/ArticleBody.tsx");
  assert.match(article, /uploadedAttachments/);
  assert.match(article, /aria-label="Pliki do pobrania"/);
  assert.ok(article.includes('trimmedParagraph.includes("](") ? null : renderTenderLinkedText('));
  assert.match(article, /<ol key=\{index\} start=\{start\}/);
  assert.match(await readProjectFile("app/admin/publikacje/PublicationForm.tsx"), /attachmentNames\.length.*Pliki do pobrania/);
  assert.match(await readProjectFile("app/admin/publikacje/ManagedPostsManager.tsx"), /aria-label="Obecne pliki"/);
});

test("publication editor, preview and public articles apply automatic justification", async () => {
  assert.match(await readProjectFile("app/admin/publikacje/MarkdownEditor.tsx"), /textAlign: "justify"/);
  assert.match(await readProjectFile("app/admin/publikacje/PublicationForm.tsx"), /<div className="prose-justified">\{content\.split/);
  assert.match(await readProjectFile("app/aktualnosci/[slug]/page.tsx"), /justify=\{post\.justify\}/);
  assert.match(await readProjectFile("app/components/ArticleBody.tsx"), /shouldJustifyArticleText \? " prose-justified"/);
  assert.match(await readProjectFile("app/globals.css"), /\.prose-justified p\s*\{\s*text-align: justify;/);
});

test("imported campaign edits take precedence in public views and require an admin import action", async () => {
  const detail = await readProjectFile("app/aktualnosci/[slug]/page.tsx");
  assert.equal(detail.match(/resolvePublishedPost\(slug, postBySlug\(slug\)\)/g)?.length, 2);
  for (const file of ["app/page.tsx", "app/aktualnosci/page.tsx"]) {
    assert.match(await readProjectFile(file), /await mergeManagedPosts\(/);
    assert.match(await readProjectFile(file), /await connection\(\)/);
  }
  const tenders = await readProjectFile("app/zapytania-ofertowe/page.tsx");
  assert.match(tenders, /await connection\(\)/);
  assert.match(tenders, /await mergeManagedPosts\(/);
  assert.ok(tenders.indexOf("await connection()") < tenders.indexOf("await mergeManagedPosts("));
  const articleBody = await readProjectFile("app/components/ArticleBody.tsx");
  assert.match(articleBody, /await applyManagedPostOverrides\(/);
  assert.match(articleBody, /await connection\(\)/);
  const archive = await readProjectFile("app/components/NewsArchive.tsx");
  assert.ok(archive.includes("[...data.posts, ...posts]"));
  const api = await readProjectFile("app/api/admin/managed-posts/route.ts");
  assert.match(api, /importExistingPost\(String\(form.get\("slug"\) \?\? ""\), session.username\)/);
  assert.ok(api.indexOf('session.role !== "admin"', api.indexOf("export async function POST")) < api.indexOf('form.get("action") === "import"'));
  const manager = await readProjectFile("app/admin/publikacje/ManagedPostsManager.tsx");
  assert.match(manager, /Włącz edycję w panelu/);
  assert.match(manager, /form.set\("action", "import"\)/);
});

test("articles omit legacy site referrals while retaining specific resource links", async () => {
  const source = await readProjectFile("app/components/ArticleBody.tsx");

  assert.doesNotMatch(source, /Zobacz materiał na obecnej stronie KRD-IG/);
  assert.doesNotMatch(source, /View the source material on the KRD-IG website/);
  assert.match(source, /Zobacz materiały techniczne Komisji Europejskiej/);
  assert.match(source, /PRZEJDŹ DO STRONY ZSRIR/);
  assert.match(source, /\{sourceLinkLabel \? \(/);
});

test("foreign trade page links the latest local export reports", async () => {
  const source = await readProjectFile("app/components/ArticleBody.tsx");
  assert.match(source, /eksport-rolno-spozywczy-2025\.pdf/);
  assert.match(source, /eksport-rolno-spozywczy-pierwsze-polrocze-2026\.pdf/);
});

test("member logos use private R2 storage with legacy D1 compatibility", async () => {
  const auth = await readProjectFile("app/lib/auth.ts");
  const logoRoute = await readProjectFile("app/api/admin/users/[id]/logo/route.ts");
  const createRoute = await readProjectFile("app/api/admin/users/create/route.ts");
  const updateRoute = await readProjectFile("app/api/admin/users/[id]/route.ts");

  assert.match(auth, /MEMBER_LOGOS_PREFIX = "member-logos\/"/);
  assert.match(auth, /getMemberDocumentsBucket\(\)\.put\(memberLogoKey\(userId\)/);
  assert.match(auth, /getMemberDocumentsBucket\(\)\.get\(memberLogoKey\(userId\)\)/);
  assert.match(auth, /bucket\.delete\(memberLogoKey\(userId\)\)/);
  assert.ok(auth.indexOf("getMemberDocumentsBucket().get(memberLogoKey(userId))") < auth.indexOf("db.select().from(memberUserLogos)"));
  assert.match(createRoute, /await saveMemberLogo\(user\.id/);
  assert.match(updateRoute, /await saveMemberLogo\(id/);
  assert.match(logoRoute, /Buffer\.from\(logo\.content, "base64"\)/);
});

test("member ticker uses active member logos with bounded administrator-controlled scaling", async () => {
  const ticker = await readProjectFile("app/components/CommissionTicker.tsx");
  const auth = await readProjectFile("app/lib/auth.ts");
  const publicLogoRoute = await readProjectFile("app/api/member-logos/[id]/route.ts");
  const editForm = await readProjectFile("app/admin/uzytkownicy/EditUserForm.tsx");
  const styles = await readProjectFile("app/globals.css");

  assert.match(ticker, /getPublicMemberBannerItems/);
  assert.match(ticker, /process\.env\.NODE_ENV === "development"\s*\? commissionBanner\.map/);
  assert.match(ticker, /src=\{withBasePath\(item\.href\)\}/);
  assert.match(ticker, /animationDuration: "calc\(448s \/ 1\.5\)"/);
  assert.match(styles, /animation: commissionTicker calc\(448s \/ 1\.5\) linear infinite/);
  assert.match(ticker, /--member-logo-scale/);
  assert.match(auth, /user\.role === "member" && user\.isActive/);
  assert.doesNotMatch(auth, /user\.role === "admin" && user\.isActive/);
  assert.match(auth, /profiles\[user\.id\]\?\.companyName\?\.trim\(\) \|\| user\.name/);
  assert.match(publicLogoRoute, /user\.id === id && user\.role === "member" && user\.isActive/);
  assert.doesNotMatch(publicLogoRoute, /getMemberProfile/);
  assert.match(editForm, /name="logoScale" type="range" min="50" max="100"/);
  assert.match(styles, /\.commission-ticker-logo-wrap \{[\s\S]*width: 100%;[\s\S]*height: 76px;[\s\S]*overflow: hidden;/);
  assert.match(styles, /\.commission-ticker-logo-wrap \{[^}]*grid-template-rows: minmax\(0, 1fr\);/);
  assert.match(styles, /\.commission-ticker-logo \{[^}]*min-height: 0;/);
  assert.match(styles, /\.commission-ticker-logo \{[\s\S]*object-fit: contain;[\s\S]*object-position: center;/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{\s*html \{[^}]*\}\s*\* \{[^}]*\}\s*\}/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{\s*\.commission-ticker-track, \.campaign-websites-track \{ animation: none; \}\s*\.commission-ticker-track-wrap, \.campaign-websites-track-wrap \{ overflow-x: auto; \}\s*\}/);
});

test("member ticker development manifest includes every repository logo", async () => {
  const items = JSON.parse((await readProjectFile("app/data/commission-banner.json")).replace(/^\uFEFF/, ""));
  const logoFiles = await readdir(new URL("../public/media/komisje/", import.meta.url));
  assert.ok(items.length > 1);
  assert.equal(new Set(items.map((item) => item.href)).size, items.length);
  assert.deepEqual(items.map((item) => item.href).sort(), logoFiles.map((name) => `/media/komisje/${name}`).sort());
  for (const item of items) {
    assert.ok(item.folder.trim());
    await access(new URL(`../public${item.href}`, import.meta.url));
  }
});

test("members map retains the Ctrl zoom hint without a redundant external-map button", async () => {
  const article = await readProjectFile("app/components/ArticleBody.tsx");
  const styles = await readProjectFile("app/globals.css");
  assert.match(article, /className="czlonkowie-map-container"/);
  assert.match(article, /className="czlonkowie-map-gesture-hint"/);
  assert.match(article, /<kbd>Ctrl<\/kbd>/);
  assert.match(article, /Hold .* and scroll to zoom the map/);
  assert.doesNotMatch(article, /Open the KRD-IG members map/);
  assert.match(styles, /\.czlonkowie-map-gesture-hint \{[^}]*pointer-events: none;/);
});

test("report archive is public while interactive bulletins and their PDF files remain member-only", async () => {
  const middleware = await readProjectFile("proxy.ts");
  const reportPage = await readProjectFile("app/tresc/[slug]/page.tsx");
  const articleBody = await readProjectFile("app/components/ArticleBody.tsx");
  const reports = await readProjectFile("app/components/BulletinReports.tsx");
  const bulletin = await readProjectFile("app/components/InteractiveBulletin.tsx");
  const pdfRoute = await readProjectFile("app/api/member/reports/[id]/pdf/route.ts");
  const reportStorage = await readProjectFile("app/lib/bulletin-reports.ts");
  const reportsApi = await readProjectFile("app/api/admin/reports/route.ts");
  const reportsManager = await readProjectFile("app/admin/raporty/ReportsManager.tsx");
  const chapters = await readProjectFile("app/lib/bulletin-chapters.ts");
  const documentClient = await readProjectFile("app/lib/bulletin-document-client.ts");
  const loginForm = await readProjectFile("app/login/czlonkowie/MemberLoginForm.tsx");
  const passwordForm = await readProjectFile("app/member/zmien-haslo/ChangePasswordForm.tsx");
  const profile = await readProjectFile("app/member/profil/page.tsx");
  const worker = await readProjectFile("worker/index.ts");
  assert.ok(middleware.includes('request.nextUrl.pathname.replace(/\\/+$/, "")'));
  assert.match(middleware, /if \(pathname === "\/tresc\/raporty" && !request\.nextUrl\.searchParams\.get\("raport"\)\) \{\s*return NextResponse\.next\(\);/);
  assert.match(middleware, /protectedMemberPrefixes = \[[^\]]*"\/tresc\/raporty"/);
  assert.match(middleware, /`\$\{pathname\}\$\{request\.nextUrl\.search\}`/);
  assert.match(middleware, /pathname === "\/login\/czlonkowie"/);
  assert.match(middleware, /safeMemberRedirect\(request\.nextUrl\.searchParams\.get\("redirect"\)\)/);
  assert.match(reportPage, /if \(selectedSlug\)/);
  const reportGate = reportPage.indexOf("if (selectedSlug)");
  const reportList = reportPage.indexOf("const reportEditions");
  assert.ok(reportGate >= 0 && reportGate < reportList);
  const authentication = reportPage.slice(reportGate, reportList);
  assert.match(authentication, /verifySessionToken/);
  assert.match(authentication, /if \(!session\) redirect/);
  assert.match(authentication, /encodeURIComponent\(selectedSlug\)/);
  assert.doesNotMatch(reportPage, /if \(slug === "raporty"\) \{\s*const session = verifySessionToken/);
  assert.doesNotMatch(reportPage, /interactive-bulletins-title|reportEditions\.map/);
  assert.match(reportPage, /reportEditions\[reportEditions\.length - 1\]\.slug/);
  assert.match(reportPage, /reportBulletinHref=\{reportBulletinHref\}/);
  assert.match(articleBody, /Biuletyn informacyjny KRD-IG/);
  assert.match(articleBody, /className="report-material-access-note"><LockKeyhole size=\{16\} aria-hidden="true" \/> dostępny po zalogowaniu<\/span>/);
  assert.match(await readProjectFile("app/globals.css"), /\.report-material-access-note \{\s*color: var\(--red\);/);
  assert.match(articleBody, /report-material-link-featured/);
  assert.match(reports, /<span>Otwórz biuletyn<\/span>/);
  assert.match(reports, /new Intl\.DateTimeFormat\("pl-PL", \{ month: "long", year: "numeric", timeZone: "UTC" \}\)/);
  assert.match(reports, /periodFormatter\.format\(new Date\(Date\.UTC\(report\.year, report\.month - 1, 1\)\)\)/);
  assert.doesNotMatch(reports, /period: `\$\{report\.month\}\.\$\{report\.year\}`/);
  assert.doesNotMatch(bulletin, /Arkusze źródłowe|Źródła i kontrola danych|\/sources\//);
  assert.match(bulletin, /\/api\/member\/reports\/\$\{report\.id\}\/pdf/);
  assert.match(pdfRoute, /verifySessionToken/);
  assert.match(pdfRoute, /"Content-Type": "application\/pdf"/);
  assert.match(reportStorage, /from "read-excel-file\/node"/);
  assert.doesNotMatch(reportStorage, /read-excel-file\/web-worker/);
  assert.doesNotMatch(reportStorage, /JSON\.stringify\(\{ sheets, model/);
  assert.doesNotMatch(reportStorage, /function trimRows/);
  assert.match(reportStorage, /stageBulletinReportSource/);
  assert.match(reportStorage, /cancelStagedBulletinReport/);
  assert.match(reportStorage, /MAX_STAGED_SHEET_CELLS = 500_000/);
  assert.match(reportStorage, /finalizeStagedBulletinReport/);
  assert.match(reportsApi, /form\.get\("mode"\) === "stage"/);
  assert.match(reportsApi, /request\.headers\.get\("content-type"\).*application\/json/);
  assert.match(reportsApi, /input\.mode === "cancel"/);
  assert.match(reportsApi, /form\.get\("mode"\) === "prepared"/);
  assert.match(reportStorage, /createPreparedBulletinReport/);
  assert.match(reportStorage, /validatePreparedBulletin/);
  assert.doesNotMatch(reportsManager, /read-excel-file\/browser/);
  assert.match(reportsManager, /formData\.set\("mode", "prepared"\)/);
  assert.match(reportsManager, /Gotowy model JSON/);
  assert.match(reportsManager, /Utwórz biuletyn z DOCX/);
  assert.match(reportsManager, /buildBulletinFromDocx\(file, period\)/);
  assert.match(reportsManager, /JSON\.stringify\(generated\.bulletin\)/);
  assert.match(reportsManager, /disabled=\{busy \|\| !approved \|\| !generated\.bulletin\.exportMap\}/);
  assert.match(reportsManager, /validatePreparedBulletin\(generated\.bulletin\)/);
  const ocrReview = await readProjectFile("app/admin/raporty/DocxOcrReview.tsx");
  assert.match(ocrReview, /Zatwierdź i dodaj dane OCR/);
  assert.match(ocrReview, /onAdd\(data\)/);
  const ocrClient = await readProjectFile("app/lib/bulletin-ocr-client.ts");
  assert.match(ocrClient, /createWorker\("pol\+eng"/);
  assert.match(ocrClient, /langPath: withBasePath\("\/ocr"\)/);
  assert.match(ocrClient, /corePath: withBasePath\("\/ocr"\)/);
  assert.doesNotMatch(ocrClient, /https?:\/\//);
  assert.match(documentClient, /pdfjs-dist\/build\/pdf\.worker\.min\.mjs\?url/);
  assert.match(documentClient, /word\/document\.xml/);
  assert.match(documentClient, /getElementsByTagNameNS\(WORDPROCESSING_NAMESPACE, "t"\)/);
  assert.doesNotMatch(documentClient, /paragraph\.textContent/);
  assert.equal((chapters.match(/id: "/g) ?? []).length, 20);
  assert.match(reportStorage, /Biuletyn informacyjny \"\$\{POLISH_MONTHS\[month - 1\]\}, \$\{year\}\"/);
  assert.doesNotMatch(reportStorage, /Biuletyn informacyjny[^\n]*narastająco/);
  assert.match(loginForm, /window\.location\.assign\(redirectTo\)/);
  assert.doesNotMatch(loginForm, /router\.push\(redirectTo\)/);
  assert.match(passwordForm, /window\.location\.assign\(safeMemberRedirect\(searchParams\.get\("redirect"\)\)\)/);
  await assert.rejects(readProjectFile("app/api/member/reports/[id]/sources/[sourceIndex]/route.ts"));
  assert.match(worker, /"\/tresc\/raporty"/);
  assert.ok(profile.indexOf('href="/admin/raporty"') < profile.indexOf('href="/admin/wstawienia"'));
  assert.match(profile, /href="\/admin\/raporty"[^>]*>\s*<strong>Biuletyny<\/strong>/);
  assert.match(profile, /href="\/tresc\/raporty">Raporty/);
});

test("deleted imported posts stay hidden in archives and sitemap with an enabled delete action", async () => {
  const manager = await readProjectFile("app/admin/publikacje/ManagedPostsManager.tsx");
  assert.doesNotMatch(manager, /disabled=\{post.imported/);
  assert.match(manager, /window.confirm/);
  const archive = await readProjectFile("app/components/NewsArchive.tsx");
  assert.match(archive, /!data.deletedSlugs\?\.includes\(post.slug\)/);
  assert.doesNotMatch(archive, /if \(!data\?\.posts\?\.length\) return/);
  assert.match(await readProjectFile("app/api/managed-posts/route.ts"), /deletedSlugs: await listDeletedPostSlugs\(\)/);
  assert.match(await readProjectFile("app/aktualnosci/[slug]/page.tsx"), /if \(!post\) \{\s*notFound\(\)/);
  assert.match(await readProjectFile("app/lib/sitemap.ts"), /!deletedRoutes.has\(route\)/);
  assert.match(await readProjectFile("app/sitemap.xml/route.ts"), /await sitemap\(\)/);
});

test("campaign dates recognize Polish months and fall back to linked publication metadata", async () => {
  const source = await readProjectFile("app/components/ArticleBody.tsx");
  const styles = await readProjectFile("app/proposals.css");
  assert.ok(source.includes("const datePattern = /^\\d{1,2}\\s+\\p{L}{3}\\s+\\d{4}$/iu;"));
  assert.ok(source.includes("newsPosts.find((post) => post.slug === campaignSlug)"));
  assert.ok(source.includes("date: dateByTitle.get(normalizeText(link.label.trim())) ??"));
  assert.ok(source.includes("campaignDateFormatter.format(new Date(campaignPost.date))"));
  assert.ok(source.includes('title="Data publikacji"'));
  assert.doesNotMatch(styles, /\.kampanie-date\s*\{\s*display:\s*none/);
  const data = JSON.parse(await readProjectFile("app/data/content.json"));
  for (const [slug, expectedDate] of [
    ["indyk-ma-wiele-do-dania-podsumowanie-wrzesnia-2024", "2024-10-31"],
    ["piknik-z-okazji-dnia-dziecka-na-dziedzincu-w-ogrodach-i-na-dziedzincu-kancelarii-prezesa-rady-ministrow", "2022-07-18"],
  ]) {
    assert.equal(data.posts.find((post) => post.slug === slug)?.date.slice(0, 10), expectedDate);
  }
});

test("home page includes the main KRD-IG sections and messaging", async () => {
  const page = await readProjectFile("app/page.tsx");

  assert.match(page, /Partner branży/);
  assert.match(page, /Najważniejsze obszary/);
  assert.match(page, /Aktualności/);
  assert.match(page, /Kompletna baza informacji/);
});

test("layout exposes the site metadata expected for production", async () => {
  const layout = await readProjectFile("app/layout.tsx");

  assert.match(layout, /KRD-IG \| Partner i głos polskiego sektora drobiarskiego/);
  assert.match(layout, /metadataBase/);
  assert.match(layout, /openGraph/);
  assert.match(layout, /twitter/);
});

test("sitemap includes static and dynamic site routes", async () => {
  const sitemap = await readProjectFile("app/lib/sitemap.ts");
  const sitemapRoute = await readProjectFile("app/sitemap.xml/route.ts");

  assert.match(sitemap, /https:\/\/krd-ig-website-concept\.lek-wet-jk\.workers\.dev/);
  assert.match(sitemap, /knowledgePages\.map/);
  assert.match(sitemap, /newsPosts\.map/);
  assert.match(sitemap, /"zapytania-ofertowe"/);
  assert.match(sitemapRoute, /application\/xml/);
});

test("footer links to Dobry Drób with its logo", async () => {
  const footer = await readProjectFile("app/components/SiteChrome.tsx");

  assert.match(footer, /https:\/\/dobrydrob\.pl\//);
  assert.match(footer, /wp-content\/uploads\/2020\/07\/logo\.png/);
  assert.match(footer, /aria-label="Dobry Drób"/);
});

test("site shell does not render the disabled chat assistant", async () => {
  const siteChrome = await readProjectFile("app/components/SiteChrome.tsx");

  assert.doesNotMatch(siteChrome, /ChatWidget/);
});

test("disabled chat contains no page self-fetch path", async () => {
  const worker = await readProjectFile("worker/index.ts");

  assert.match(worker, /const CHAT_FEATURE_DISABLED = true as const;/);
  assert.doesNotMatch(worker, /SOURCE_SITE_BASE_URL|fetchSourceContext|fetchSiteText/);
});

test("Cloudflare Worker caches only anonymous public HTML pages", async () => {
  const worker = await readProjectFile("worker/index.ts");

  assert.match(worker, /const PUBLIC_PAGE_CACHE_SECONDS = 300;/);
  assert.match(worker, /request\.headers\.has\("cookie"\)/);
  assert.match(worker, /request\.headers\.has\("authorization"\)/);
  assert.match(worker, /\["\/api", "\/admin", "\/member", "\/login", "\/podglad-zmian", "\/tresc\/raporty"\]/);
  assert.match(worker, /if \(!cache\) \{[\s\S]*return handler\.fetch\(request, env, ctx\);/);
  assert.match(worker, /headers\.set\("x-worker-cache", "HIT"\)/);
  assert.match(worker, /headers\.set\("x-worker-cache", "MISS"\)/);
  assert.match(worker, /ctx\.waitUntil\(cache\.put\(request, cacheableResponse\.clone\(\)\)\.catch/);
});

test("tender archive includes the contractor selection post for the national poultry image protection project", async () => {
  const source = await readProjectFile("app/lib/content.ts");

  assert.match(
    source,
    /wybor-wykonawcy-projektu-zadania-pt-ochrona-wizerunku-polskiego-sektora-drobiarskiego-na-rynku-krajowym-wraz-z-przeprowadzeniem-przez-niezalezny-podmiot-badania-efektywnosci-proje-2/,
  );
  assert.match(source, /Instytut Badań Internetu i Mediów Społecznościowych sp\. z o\.o\./);
});

test("tender posts normalize the required filter tags for the archive", async () => {
  const source = await readProjectFile("app/lib/content.ts");

  assert.match(source, /normalizeTenderCategories/);
  assert.match(source, /normalizedCategories\.add\("Zapytania ofertowe"\)/);
  assert.match(source, /normalizedCategories\.add\("Wybór wykonawcy"\)/);
  assert.match(source, /normalizedCategories\.add\("Zaproszenie do składania ofert"\)/);
  assert.match(source, /normalizedCategories\.add\("Wyniki postępowania"\)/);
});

test("core routes and navigation targets exist in the project", async () => {
  const routes = [
    "o-izbie",
    "aktualnosci",
    "rynek",
    "hodowla",
    "zrownowazony-rozwoj",
    "dezinformacja",
    "baza-wiedzy",
    "czlonkostwo",
    "kontakt",
    "dokumenty",
    "zapytania-ofertowe",
  ];

  await Promise.all(
    routes.map((route) => access(new URL(`../app/${route}/page.tsx`, import.meta.url))),
  );
});

test("about hub shows its complete hero image without cropping", async () => {
  const page = await readProjectFile("app/o-izbie/page.tsx");
  const breedingPage = await readProjectFile("app/hodowla/page.tsx");
  const marketPage = await readProjectFile("app/rynek/page.tsx");
  const hub = await readProjectFile("app/components/HubPage.tsx");

  assert.match(page, /imageAspectRatio="980 \/ 654"/);
  assert.match(breedingPage, /imageAspectRatio="480 \/ 456"/);
  assert.match(breedingPage, /imageWidth="80%"/);
  assert.match(marketPage, /image="\/media\/trendy\.jpg"/);
  assert.match(marketPage, /imageAspectRatio="740 \/ 444"/);
  assert.match(hub, /marginInline: imageWidth \? "auto" : undefined/);
});

test("food disinformation action displays its horizontal logo without cropping", async () => {
  const articleBody = await readProjectFile("app/components/ArticleBody.tsx");
  const page = await readProjectFile("app/tresc/[slug]/page.tsx");
  const styles = await readProjectFile("app/globals.css");

  assert.match(page, /\/media\/stop_dez_clear\.png/);
  assert.match(page, /"akcja-stopdezinformacjizywnosciowej"[\s\S]*"article-hero-image-logo"/);
  assert.match(page, /shouldJustifyArticleContent[\s\S]*"akcja-stopdezinformacjizywnosciowej"/);
  assert.match(articleBody, /displayParagraph === "www\.stopdezinformacjizywnosciowej\.pl"[\s\S]*href="https:\/\/stopdezinformacjizywnosciowej\.pl\/"/);
  assert.match(articleBody, /\.filter\(\(paragraph\) => paragraph !== "Dowiedz się więcej na stronie"\)/);
  assert.match(articleBody, /\[👉 stopdezinformacjizywnosciowej\.pl\]\(https:\/\/stopdezinformacjizywnosciowej\.pl\/\)/);
  assert.match(styles, /\.article-hero-grid > img\.article-hero-image-logo[\s\S]*aspect-ratio: 52 \/ 19[\s\S]*object-fit: contain/);
});

test("campaigns page uses the recovered local hero image", async () => {
  const page = await readProjectFile("app/tresc/[slug]/page.tsx");
  const image = await readFile(new URL("../public/media/kampanie-spot-2026.png", import.meta.url));

  assert.match(page, /slug === "kampanie"\s*\?\s*"\/media\/kampanie-spot-2026\.png"/);
  assert.match(page, /alt=\{slug === "kampanie" \? "Nie każda informacja gra fair\. Przekonaj się\." : ""\}/);
  assert.deepEqual(image.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
});

test("important link card logos keep their proportions inside stable frames", async () => {
  const styles = await readProjectFile("app/globals.css");

  assert.match(styles, /\.wazne-link-logo \{[\s\S]*width: 72px;[\s\S]*height: 64px;[\s\S]*flex: 0 0 72px;/);
  assert.match(styles, /\.wazne-link-logo img \{[\s\S]*width: calc\(100% - 12px\);[\s\S]*height: calc\(100% - 12px\);[\s\S]*margin: 0;[\s\S]*object-fit: contain;/);
});

test("board and council content remains present with mailto links", async () => {
  const source = await readProjectFile("app/components/ArticleBody.tsx");

  assert.match(source, /Dariusz Goszczyński/);
  assert.match(source, /Prezes Zarządu KRD-IG/);
  assert.match(source, /Adam Sojka/);
  assert.match(source, /Tomasz Szulc/);
  assert.match(source, /Władysław Piasecki/);
  assert.match(source, /Przewodniczący Rady Izby/);
  assert.match(source, /board-email-link/);
  assert.match(source, /mailto:/);
});

test("header keeps member controls and membership CTA inside their responsive grid area", async () => {
  const source = await readProjectFile("app/components/SiteChrome.tsx");
  const css = await readProjectFile("app/proposals.css");
  assert.match(source, /<div className="header-actions">\s*<nav className="header-account"/);
  assert.match(source, /\/en\/membership" : "\/czlonkostwo"/);
  assert.match(css, /\.header-actions \{ grid-column: 2; grid-row: 1;/);
  assert.match(css, /\.header-actions \{ grid-column: 1 \/ -1; grid-row: 2;/);
  assert.match(css, /\.header-inner > \.mobile-menu \{ grid-column: 2; grid-row: 1;/);
});

test("about page renders locally bundled official partner organisation logos", async () => {
  const source = await readProjectFile("app/components/ArticleBody.tsx");

  assert.match(source, /slug === "o-nas"/);
  assert.match(source, /partner-organisations/);
  const partners = source.slice(source.indexOf("const partnerOrganisations = ["), source.indexOf("export async function ArticleBody"));
  const logos = [...partners.matchAll(/logo: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(logos, ["avec.png", "uecbv.png", "clitravi.png", "ipc.svg", "wpsa.png", "elpha.svg", "fgz.png"].map((file) => `/media/partners/${file}`));
  for (const logo of logos) {
    const bytes = await readFile(new URL(`../public${logo}`, import.meta.url));
    if (logo.endsWith(".png")) {
      assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], logo);
      assert.ok(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0, logo);
    } else {
      const svg = bytes.toString("utf8");
      assert.match(svg, /<svg\b/);
      assert.doesNotMatch(svg, /<text\b|<(?:script|foreignObject|image)\b|(?:href|src)\s*=/i);
    }
  }
  assert.match(source, /name: "UECBV"/);
});

test("CSV import accepts Polish header names with diacritics", async () => {
  const source = await readProjectFile("app/api/admin/users/import/route.ts");

  assert.match(source, /export function normalizeCsvHeader/);
  assert.match(source, /\[ą\]/g);
  assert.match(source, /\[ć\]/g);
  assert.match(source, /\[ł\]/g);
  assert.match(source, /\[ó\]/g);
  assert.match(source, /\[żź\]/g);
  assert.match(source, /\["haslo", "password"\]/);
});

test("methodology materials are public and administrator-managed", async () => {
  const storage = await readProjectFile("app/lib/member-documents.ts");
  const publicApi = await readProjectFile("app/api/member/documents/route.ts");
  const download = await readProjectFile("app/member/dokumenty/[file]/route.ts");
  const upload = await readProjectFile("app/api/admin/member-documents/upload/route.ts");
  const component = await readProjectFile("app/components/MethodologyDocuments.tsx");
  const article = await readProjectFile("app/components/ArticleBody.tsx");

  assert.match(storage, /"methodology"/);
  assert.match(storage, /`\$\{scope\}-documents\/`/);
  assert.match(publicApi, /!session && scope !== "methodology"/);
  assert.match(download, /!verifySessionToken\(sessionToken\) && scope !== "methodology"/);
  assert.match(upload, /\.pdf.*\.docx.*\.xlsx.*\.jpg.*\.jpeg.*\.png/);
  assert.match(component, /Dodaj materiał/);
  assert.match(component, /Zastąp/);
  assert.match(component, /Usuń/);
  assert.match(article, /<MethodologyDocuments \/>/);
  assert.doesNotMatch(article, /https:\/\/krd-ig\.com\.pl\/rozdzial-1_2020\//);
});

test("methodology administration has its own profile tile and editable publication titles", async () => {
  const profile = await readProjectFile("app/member/profil/page.tsx");
  const admin = await readProjectFile("app/admin/metodyka-i-biuletyny/page.tsx");
  const component = await readProjectFile("app/components/MethodologyDocuments.tsx");
  const upload = await readProjectFile("app/api/admin/member-documents/upload/route.ts");
  const update = await readProjectFile("app/api/admin/member-documents/[file]/route.ts");
  const middleware = await readProjectFile("proxy.ts");

  assert.match(profile, /href="\/admin\/metodyka-i-biuletyny"/);
  assert.match(admin, /session\.role !== "admin"/);
  assert.match(admin, /<MethodologyDocuments manage \/>/);
  assert.match(component, /Tytuł publikacji/);
  assert.match(component, /Edytuj tytuł/);
  assert.match(component, /formData\.append\("title", publicationTitle\)/);
  assert.match(component, /uploadFile\(file, document\.title, document\.fileName\)/);
  assert.match(component, /method: "PATCH"/);
  assert.match(upload, /normalizeMethodologyTitle\(formData\?\.get\("title"\)\)/);
  assert.match(update, /session\.role !== "admin"/);
  assert.match(update, /updateMethodologyDocumentTitle\(file, title, session\.username\)/);
  assert.match(middleware, /searchParams\.get\("scope"\) === "methodology"/);
  assert.match(profile, /Materiały i publikacje Działu Hodowli i Oceny Drobiu/);
  assert.match(upload, /randomUUID\(\)/);
  assert.match(upload, /Materiał do zastąpienia nie został znaleziony/);
});
