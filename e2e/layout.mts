import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export async function checkWidths(
  page: Page,
  isMobile: boolean,
  selector = 'main'
) {
  const main = page.locator(selector);
  for (const width of isMobile ? [360, 390] : [1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const size of [16, 32]) {
      const style = await page.addStyleTag({
        content: `html {font-size:${size}px}`,
      });
      expect(
        await main.evaluate(
          element => element.scrollWidth <= element.clientWidth
        ),
        `${width}px viewport with ${size}px text`
      ).toBe(true);
      await style.evaluate(element => element.parentNode?.removeChild(element));
    }
  }
}

export async function checkLayout(
  page: Page,
  isMobile: boolean,
  selector = 'main'
) {
  await checkWidths(page, isMobile, selector);
  // A button that has just been enabled fades in. Measure its final colours.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        animation =>
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().endTime === Infinity
      )
  );
  const { violations } = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(node => node.target),
    }))
  ).toEqual([]);
}
