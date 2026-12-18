import { test, expect } from '@playwright/test';
test('static demo keeps changes while switching roles without calling the server', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/\/(api|socket\.io)\//.test(r.url())) errors.push(r.url());
  });
  page.on('websocket', (ws) => errors.push(ws.url()));
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  async function enter(name: string) {
    await page.locator('.demo-entry button').filter({ hasText: name }).click();
    await expect(
      page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ }),
    ).toBeVisible();
  }
  async function switchRole() {
    if (await button('Open navigation').isVisible()) await button('Open navigation').click();
    await button('Switch role').click();
    await expect(button('Reset demo')).toBeVisible();
  }
  await page.goto('/');
  await expect(button('Reset demo')).toBeVisible();
  await expectNoOverflow();
  await page.screenshot({ path: test.info().outputPath('login.png'), fullPage: true });
  await enter('Employee');
  await page.goto('/requests');
  await button('Request leave').click();
  await button('Submit leave request').click();
  await expect(page.getByRole('row').filter({ hasText: 'Amaya Silva' })).toBeVisible();
  await switchRole();
  await enter('Manager');
  await page.goto('/requests');
  await page
    .getByRole('row')
    .filter({ hasText: 'Amaya Silva' })
    .getByRole('button', { name: 'Review' })
    .click();
  await page.getByLabel('Decision note').fill('Approved for demonstration');
  await button('Save decision').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/schedule');
  await button('Generate roster').first().click();
  await button('Generate draft').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button('Review & publish').click();
  await expect(button('Publish & notify team')).toBeEnabled();
  const ack = page.getByLabel(/Coverage acknowledgement/);
  if (await ack.isVisible()) await ack.fill('Arrange extra coverage');
  await button('Publish & notify team').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Employee shift summary' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByText('Export CSV').click();
  expect((await download).suggestedFilename()).toMatch(/csv$/);
  await switchRole();
  await enter('Employee');
  await page.goto('/requests');
  await page.getByLabel('Request status').selectOption('APPROVED');
  await expect(page.getByRole('row').filter({ hasText: 'Amaya Silva' })).toBeVisible();
  await switchRole();
  await enter('System Admin');
  await page.goto('/settings');
  await button('User accounts').click();
  await expect(page.getByText('admin@crewx.demo')).toBeVisible();
  await switchRole();
  page.once('dialog', (dialog) => dialog.accept());
  await button('Reset demo').click();
  await expect(page.getByText(/Demo reset/)).toBeVisible();
  await enter('Employee');
  await page.goto('/requests');
  await page.getByLabel('Request status').selectOption('APPROVED');
  await expect(page.getByText('No requests found')).toBeVisible();
  expect(errors).toEqual([]);
  async function expectNoOverflow() {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});
