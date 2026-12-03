import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";

import { SITES } from "../src/main/sites";
import type { SiteKey } from "../src/shared/contracts";
import { getCopy } from "../src/shared/copy";
import { InitialSitePicker } from "../src/renderer/initial-site-picker";
import { mountDom } from "./ui/dom-harness";

test("initial site picker starts unchecked, supports region toggles, preserves canonical order, and opens all", async () => {
  const opened: (readonly SiteKey[])[] = [];
  const copy = getCopy("zh-CN");
  const h = await mountDom(
    <InitialSitePicker copy={copy} sites={SITES} firstRun onOpen={(next) => { opened.push(next); }} />
  );
  try {
    const checkboxes = [...h.document.querySelectorAll<HTMLInputElement>('input[name="initial-sites"]')];
    assert.equal(checkboxes.length, SITES.length);
    assert.equal(checkboxes.every((box) => !box.checked), true);
    const openSelected = h.document.querySelector<HTMLButtonElement>("[data-setup-open-selected]")!;
    const openAll = h.document.querySelector<HTMLButtonElement>("[data-setup-open-all]")!;
    const clear = h.document.querySelector<HTMLButtonElement>('[data-setup-preset="clear"]')!;
    assert.equal(openSelected.disabled, true);
    assert.equal(clear.disabled, true);
    assert.equal(openAll.disabled, false);
    assert.equal(h.document.querySelector("h1")?.textContent, copy.siteSetupTitle);

    // Pick Kimi before ChatGPT and verify canonical SITES order is preserved on submit.
    await h.click(h.document.querySelector<HTMLElement>('[data-site-key="kimi"]')!);
    await h.click(h.document.querySelector<HTMLElement>('[data-site-key="chatgpt"]')!);
    assert.equal(openSelected.disabled, false);
    assert.equal(openSelected.textContent, "打开已选站点 (2)");
    await h.click(openSelected);
    assert.deepEqual(opened, [["chatgpt", "kimi"]]);

    // Toggle Global preset on, then off.
    const intl = h.document.querySelector<HTMLButtonElement>('[data-setup-preset="intl"]')!;
    await h.click(intl);
    assert.equal(intl.getAttribute("aria-pressed"), "true");
    assert.equal(openSelected.textContent, "打开已选站点 (4)");
    await h.click(intl);
    assert.equal(intl.getAttribute("aria-pressed"), "false");
    assert.equal(openSelected.textContent, "打开已选站点 (1)");

    // Clear resets all checked boxes; Open all opens all nine in canonical order.
    await h.click(clear);
    assert.equal(openSelected.disabled, true);
    await h.click(openAll);
    assert.deepEqual(opened[1], SITES.map((site) => site.key));
  } finally {
    await h.close();
  }
});

test("initial site picker switches heading for manual empty desk, locks controls while busy, and renders all locales", async () => {
  for (const locale of ["en", "zh-CN", "zh-TW"] as const) {
    const copy = getCopy(locale);
    const h = await mountDom(
      <InitialSitePicker copy={copy} sites={SITES} firstRun={false} busy onOpen={() => {}} />
    );
    try {
      assert.equal(h.document.querySelector("h1")?.textContent, copy.siteSetupEmptyTitle);
      assert.equal(h.document.querySelector<HTMLButtonElement>("[data-setup-open-selected]")?.disabled, true);
      assert.equal(h.document.querySelector<HTMLButtonElement>("[data-setup-open-all]")?.disabled, true);
      assert.equal(h.document.querySelector<HTMLButtonElement>('[data-setup-preset="intl"]')?.disabled, true);
      assert.equal(h.document.querySelector<HTMLButtonElement>("[data-setup-open-selected]")?.textContent, copy.sitePagesOpening);
      assert.equal(
        [...h.document.querySelectorAll<HTMLInputElement>('input[name="initial-sites"]')].every((box) => box.disabled),
        true
      );
    } finally {
      await act(async () => {});
      await h.close();
    }
  }
});
