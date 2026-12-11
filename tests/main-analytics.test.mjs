import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(
  new URL("../src/app/analytics.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(
  source.replaceAll("import.meta.env", "testEnv"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2023,
    },
  },
);

function setup(env = {}) {
  const scripts = [];
  const window = {};
  const context = vm.createContext({
    exports: {},
    testEnv: {
      PROD: true,
      MODE: "production",
      VITE_GA_ID: "G-DKMT3KRQT2",
      ...env,
    },
    window,
    document: {
      createElement: () => ({}),
      head: { append: (script) => scripts.push(script) },
    },
  });
  vm.runInContext(outputText, context);
  return {
    ...context.exports,
    window,
    scripts,
    commands: () =>
      JSON.parse(
        JSON.stringify(
          (window.dataLayer ?? []).map((item) => Array.from(item)),
        ),
      ),
  };
}

test("no loading or events before consent initialization", () => {
  const analytics = setup();
  analytics.trackContactLinkClick({ method: "phone", location: "header" });
  assert.equal(analytics.scripts.length, 0);
  assert.deepEqual(analytics.commands(), []);
});

test("loads the supplied Google snippet once, without an extra page_view or config", () => {
  const analytics = setup();
  analytics.initAnalytics();
  analytics.initAnalytics();
  assert.equal(analytics.scripts.length, 1);
  assert.equal(
    analytics.scripts[0].src,
    "https://www.googletagmanager.com/gtm.js?id=G-DKMT3KRQT2",
  );
  assert.equal(analytics.scripts[0].async, true);
  assert.deepEqual(
    analytics.commands().map(([command]) => command),
    ["consent", "js"],
  );
  assert.equal(analytics.commands()[0][2].analytics_storage, "granted");
  assert.equal(analytics.commands()[0][2].ad_storage, "denied");
});

test("preserves existing event names and parameters, directing them only to the new ID", () => {
  const analytics = setup();
  analytics.initAnalytics();
  const cases = [
    ["trackCtaClick", "cta_click", { label: "umow_termin", location: "hero" }],
    [
      "trackContactLinkClick",
      "contact_link_click",
      { method: "phone", location: "header" },
    ],
    [
      "trackFormSubmit",
      "form_submit",
      { status: "success", location: "contact_form" },
    ],
    [
      "trackServiceCardClick",
      "service_card_click",
      { service: "wymiana_opon", location: "services" },
    ],
    ["trackFaqOpen", "faq_open", { question: "wycena", location: "faq" }],
    [
      "trackNavigationClick",
      "navigation_click",
      { target: "contact", location: "desktop_menu" },
    ],
    ["trackSectionView", "section_view", { section: "services" }],
  ];
  for (const [helper, , params] of cases) analytics[helper](params);
  assert.deepEqual(
    analytics.commands().filter(([command]) => command === "event"),
    cases.map(([, event, params]) => [
      "event",
      event,
      { ...params, send_to: "G-DKMT3KRQT2" },
    ]),
  );
});

test("never initializes in promo, development, or without a valid ID", () => {
  for (const env of [
    { MODE: "promo" },
    { PROD: false },
    { VITE_GA_ID: "" },
    { VITE_GA_ID: "invalid" },
  ]) {
    const analytics = setup(env);
    analytics.initAnalytics();
    analytics.trackSectionView({ section: "hero" });
    assert.equal(analytics.scripts.length, 0);
    assert.deepEqual(analytics.commands(), []);
  }
});
