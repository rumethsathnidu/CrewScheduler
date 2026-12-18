import { test, expect, type Page } from '@playwright/test';
import { DateTime } from 'luxon';
import type { Revision, Shift } from '../src/types';

async function login(page: Page, role: 'manager' | 'employee' | 'admin' | `person${number}`) {
  await page.goto('/login');
  await page.getByLabel('Email address', { exact: true }).fill(`${role}@crewx.demo`);
  await page.getByLabel('Password', { exact: true }).fill('CrewX-demo-2026!');
  await page.getByRole('button', { name: 'Sign in to CrewX' }).click();
  await expect(
    page.getByRole('heading', { name: /Good (morning|afternoon|evening),/ }),
  ).toBeVisible();
}
async function navigate(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Open navigation', exact: true });
  const mobile = await menu.isVisible();
  if (mobile) await menu.click();
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page.locator('.sidebar-scrim')).toHaveCount(0);
  if (mobile) await expect(page.locator('.sidebar')).not.toBeInViewport();
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

test('employee can sign in through the numeric loopback hostname', async ({ page }, testInfo) => {
  const localUrl = new URL(testInfo.project.use.baseURL!);
  localUrl.hostname = '127.0.0.1';
  localUrl.pathname = '/login';
  await page.goto(localUrl.toString());
  await page.getByLabel('Email address', { exact: true }).fill('employee@crewx.demo');
  await page.getByLabel('Password', { exact: true }).fill('CrewX-demo-2026!');
  await page.getByRole('button', { name: 'Sign in to CrewX' }).click();
  await expect(
    page.getByRole('heading', { name: /Good (morning|afternoon|evening),/ }),
  ).toBeVisible();
  await expect(page.getByText('Everything in sync', { exact: true })).toBeAttached();
});

test('manager can navigate real data, switch roster views, and dismiss a keyboard-accessible dialog', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page, 'manager');
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('dashboard.png'),
    fullPage: true,
    scale: 'css',
  });
  await navigate(page, 'Schedule');
  await expect(page.getByRole('heading', { name: 'Make the week work.' })).toBeVisible();
  await page.getByRole('button', { name: 'Table view', exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: 'Calendar view', exact: true }).click();
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  await expect(page.locator('.month-grid')).toBeVisible();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.getByRole('button', { name: 'Day', exact: true }).click();
  await expect(
    page.locator('.roster-board, .mobile-agenda').filter({ visible: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.getByRole('button', { name: 'Generate roster', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('schedule.png'),
    fullPage: true,
    scale: 'css',
  });
  await navigate(page, 'People');
  await page.getByRole('textbox', { name: 'Search employees' }).fill('Amaya');
  await expect(page.getByRole('button', { name: /Amaya Silva/ })).toBeVisible();
  await expectNoOverflow(page);
  await navigate(page, 'Reports');
  await expect(page.getByRole('heading', { name: 'Employee shift summary' })).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('reports.png'), fullPage: true, scale: 'css' });
  expect(errors).toEqual([]);
});

test('complete roster publication, leave approval, and replacement workflow', async ({
  page: manager,
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const zone = 'Asia/Colombo';
  // Separate weeks keep desktop/mobile writes independent within the disposable database.
  const week = DateTime.now()
    .setZone(zone)
    .startOf('week')
    .plus({
      weeks: testInfo.project.name === 'mobile' ? 5 : 3,
    });
  const date = week.toISODate()!;
  const scheduleUrl = `/schedule?date=${date}`;
  const shiftName = `Workflow ${testInfo.project.name}`;
  const note = `Browser workflow ${testInfo.project.name} ${date}`;
  const errors: string[] = [];
  const employeeContext = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: manager.viewportSize(),
    isMobile: testInfo.project.use.isMobile,
    hasTouch: testInfo.project.use.hasTouch,
  });
  const employee = await employeeContext.newPage();
  for (const page of [manager, employee])
    page.on('pageerror', (error) => errors.push(error.message));

  async function rosters(page: Page, view: 'draft' | 'published'): Promise<Revision[]> {
    const response = await page.request.get(
      `/api/v1/rosters?start=${date}&end=${week.plus({ days: 6 }).toISODate()}&departmentId=operations&view=${view}`,
    );
    expect(response.ok()).toBe(true);
    return response.json();
  }
  async function table(page: Page) {
    await page.goto(scheduleUrl);
    await page.getByRole('button', { name: 'Table view', exact: true }).click();
    await expect(
      page
        .getByRole('table')
        .or(page.getByText('No published shifts here yet', { exact: true }))
        .or(page.getByText('A fresh start for this roster', { exact: true })),
    ).toBeVisible();
  }
  const namedRow = (page: Page) =>
    page.getByRole('row').filter({ has: page.getByRole('cell', { name: shiftName, exact: true }) });
  const assignmentIds = (shift: Shift) => shift.assignments.map((a) => a.employeeId).sort();
  const unchangedShifts = (revision: Revision, key: string) =>
    revision.shifts
      .filter((s) => s.key !== key)
      .map((s) => ({
        key: s.key,
        name: s.name,
        start: s.start,
        end: s.end,
        requiredCount: s.requiredCount,
        assignments: assignmentIds(s),
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  async function publish() {
    await manager.getByRole('button', { name: 'Review & publish', exact: true }).click();
    const dialog = manager.getByRole('dialog', { name: 'One last look before sharing' });
    await expect(dialog.getByText('All assigned shifts pass the scheduling rules.')).toBeVisible();
    await dialog
      .getByLabel('Coverage acknowledgement')
      .fill('Reviewed test coverage gap; arrange additional cover.');
    await dialog.getByRole('button', { name: 'Publish & notify team' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      manager.getByRole('button', { name: 'Review & publish', exact: true }),
    ).toHaveCount(0);
  }

  try {
    await login(manager, 'manager');
    await login(employee, 'employee');
    await table(manager);
    await manager.getByRole('button', { name: 'Generate roster', exact: true }).first().click();
    await manager.getByRole('button', { name: 'Generate draft', exact: true }).click();
    await expect(manager.getByRole('dialog')).toHaveCount(0);
    const [generated] = await rosters(manager, 'draft');
    expect(generated.status).toBe('DRAFT');
    expect(generated.shifts).toHaveLength(21);
    const target = generated.shifts.find((s) =>
      s.assignments.some((a) => a.employeeId === 'employee-002'),
    )!;
    expect(target).toBeDefined();
    const sorted = [...generated.shifts].sort((a, b) => a.start.localeCompare(b.start));
    await manager
      .locator('tbody tr')
      .nth(sorted.findIndex((s) => s.key === target.key))
      .getByRole('button', { name: 'Edit', exact: true })
      .click();
    await manager.getByLabel('Shift name', { exact: true }).fill(shiftName);
    await manager.getByRole('button', { name: 'Save draft changes' }).click();
    await expect(manager.getByRole('dialog')).toHaveCount(0);
    await expect(namedRow(manager)).toContainText('Amaya Silva');

    // Leave a deliberate unrelated vacancy to exercise acknowledgement and targeted repair.
    const unrelatedIndex = sorted.findIndex((s) => s.key !== target.key);
    await manager
      .locator('tbody tr')
      .nth(unrelatedIndex)
      .getByRole('button', { name: 'Edit', exact: true })
      .click();
    await manager
      .getByLabel('People needed')
      .fill(String(sorted[unrelatedIndex].requiredCount + 1));
    await manager.getByRole('button', { name: 'Save draft changes' }).click();
    await expect(manager.getByRole('dialog')).toHaveCount(0);

    await table(employee);
    await expect(employee.getByText('No published shifts here yet', { exact: true })).toBeVisible();
    expect(await rosters(employee, 'published')).toEqual([]);
    await publish();
    const [published] = await rosters(manager, 'published');
    await table(employee);
    await expect(namedRow(employee)).toContainText('Amaya Silva');
    await expectNoOverflow(employee);
    await employee.screenshot({
      path: testInfo.outputPath('workflow-published.png'),
      fullPage: true,
    });
    await employee.getByRole('button', { name: /^Notifications/ }).click();
    await expect(
      employee.getByRole('button', { name: /Your schedule is ready/ }).filter({ hasText: date }),
    ).toBeVisible();

    await navigate(employee, 'Requests');
    await employee.getByRole('button', { name: 'Request leave', exact: true }).click();
    await employee.getByLabel('Full days', { exact: true }).uncheck();
    const start = DateTime.fromISO(target.start, { zone });
    const end = DateTime.fromISO(target.end, { zone });
    await employee.getByLabel('First day', { exact: true }).fill(start.toISODate()!);
    await employee.getByLabel('Last day (inclusive)', { exact: true }).fill(end.toISODate()!);
    await employee.getByLabel('Start time', { exact: true }).fill(start.toFormat('HH:mm'));
    await employee.getByLabel('End time', { exact: true }).fill(end.toFormat('HH:mm'));
    await employee.getByLabel('Note (optional)').fill(note);
    await employee.getByRole('button', { name: 'Submit leave request' }).click();
    await expect(employee.getByRole('dialog')).toHaveCount(0);
    await expect(employee.getByRole('row').filter({ hasText: 'Amaya Silva' })).toContainText(
      'pending',
    );
    await table(employee);
    await expect(namedRow(employee)).toBeVisible();

    await navigate(manager, 'Requests');
    await manager.getByLabel('Search requests').fill('Amaya Silva');
    await manager.getByRole('button', { name: 'Review', exact: true }).click();
    const review = manager.getByRole('dialog', { name: 'Leave request', exact: true });
    await expect(review.getByText(note, { exact: true })).toBeVisible();
    await expect(review.getByText('1 assignments affected', { exact: true })).toBeVisible();
    await expect(review).toContainText(shiftName);
    await manager.getByRole('combobox', { name: 'Decision', exact: true }).selectOption('APPROVED');
    await manager
      .getByLabel('Decision note', { exact: true })
      .fill('Approved; replacement cover reviewed in the working roster.');
    await review.screenshot({ path: testInfo.outputPath('workflow-leave-review.png') });
    await manager.getByRole('button', { name: 'Save decision', exact: true }).click();
    await expect(review).toHaveCount(0);

    const [liveAfterLeave] = await rosters(manager, 'published');
    const [repair] = await rosters(manager, 'draft');
    expect(repair.status).toBe('DRAFT');
    const liveTarget = liveAfterLeave.shifts.find((s) => s.key === target.key)!;
    const replacementTarget = repair.shifts.find((s) => s.key === target.key)!;
    expect(assignmentIds(liveTarget)).toEqual(
      assignmentIds(target).filter((id) => id !== 'employee-002'),
    );
    expect(assignmentIds(replacementTarget)).not.toContain('employee-002');
    expect(replacementTarget.assignments).toHaveLength(target.requiredCount);
    expect(unchangedShifts(liveAfterLeave, target.key)).toEqual(
      unchangedShifts(published, target.key),
    );
    expect(unchangedShifts(repair, target.key)).toEqual(unchangedShifts(published, target.key));
    const replacementId = assignmentIds(replacementTarget).find(
      (id) => !assignmentIds(target).includes(id),
    )!;
    expect(replacementId).toBeDefined();
    const replacementNumber = Number(replacementId.split('-')[1]);

    // Keep the employee portal open to verify live removal after another user approves leave.
    await expect(namedRow(employee)).toHaveCount(0);
    await employee.getByRole('button', { name: /^Notifications/ }).click();
    await expect(
      employee
        .getByRole('button', { name: /Shift assignment removed/ })
        .filter({ hasText: shiftName }),
    ).toBeVisible();
    await navigate(employee, 'Requests');
    await employee.getByLabel('Request status').selectOption('APPROVED');
    await employee
      .getByRole('row')
      .filter({ hasText: 'Amaya Silva' })
      .filter({ hasText: `${start.toFormat('d LLL')} – ${end.toFormat('d LLL')}` })
      .getByRole('button', { name: 'Details' })
      .click();
    await expect(employee.getByRole('dialog')).toContainText(note);
    await employee.keyboard.press('Escape');

    // A separate login confirms the replacement is hidden until the second publication.
    await employeeContext.clearCookies();
    await login(employee, replacementNumber === 1 ? 'manager' : `person${replacementNumber}`);
    await table(employee);
    if (replacementNumber === 1)
      await employee.getByRole('button', { name: 'Published', exact: true }).click();
    expect(
      (await rosters(employee, 'published'))
        .flatMap((r) => r.shifts)
        .filter((s) => s.assignments.some((a) => a.employeeId === replacementId))
        .some((s) => s.key === target.key),
    ).toBe(false);
    await expect(namedRow(employee)).toHaveCount(0);
    await table(manager);
    await expect(namedRow(manager)).not.toContainText('Amaya Silva');
    await expectNoOverflow(manager);
    await manager.screenshot({
      path: testInfo.outputPath('workflow-replacement-draft.png'),
      fullPage: true,
    });
    await publish();
    const [republished] = await rosters(manager, 'published');
    expect(assignmentIds(republished.shifts.find((s) => s.key === target.key)!)).toEqual(
      assignmentIds(replacementTarget),
    );
    expect(unchangedShifts(republished, target.key)).toEqual(
      unchangedShifts(published, target.key),
    );
    await table(employee);
    await expect(namedRow(employee)).toBeVisible();
    await employee.screenshot({
      path: testInfo.outputPath('workflow-replacement-published.png'),
      fullPage: true,
    });
    await employeeContext.clearCookies();
    await login(employee, 'employee');
    await table(employee);
    await expect(namedRow(employee)).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await employeeContext.close();
  }
});
test('employee sees only the employee portal and can prepare a request', async ({
  page,
}, testInfo) => {
  await login(page, 'employee');
  await page.goto('/people');
  await expect(page).toHaveURL(/\/$/);
  await navigate(page, 'Requests');
  await page.getByRole('button', { name: 'Request leave', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'A little time away' })).toBeVisible();
  await expect(page.getByLabel('Team member')).toHaveValue('employee-002');
  await page.keyboard.press('Escape');
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('employee-requests.png'),
    fullPage: true,
    scale: 'css',
  });
});
test('System Admin sees request impact before deciding', async ({ page }, testInfo) => {
  await login(page, 'admin');
  await page.goto('/requests');
  await page.getByRole('button', { name: 'Review', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Published schedule impact' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Decision', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save decision', exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Save decision', exact: true })).toBeInViewport();
  await expectNoOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('request-review.png'), scale: 'css' });
  await page.keyboard.press('Escape');
});

test('System Admin can navigate settings, inspect rules, and prepare an account', async ({
  page,
}, testInfo) => {
  await login(page, 'admin');
  await navigate(page, 'Settings & templates');
  await expect(page.getByRole('heading', { name: 'The way your workplace works.' })).toBeVisible();
  await page.getByRole('button', { name: 'Organisation & rules', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Organisation & scheduling rules' }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('admin-rules.png'),
    fullPage: true,
    scale: 'css',
  });
  await page.getByRole('button', { name: 'User accounts', exact: true }).click();
  await expect(page.getByRole('cell', { name: /admin@crewx.demo/ })).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Create an account' })).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'Role', exact: true }).locator('option'),
  ).toHaveText(['System Admin', 'Manager', 'Employee']);
  await expect(page.getByLabel('Initial password')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
