import { expect, test, type Page } from "@playwright/test";

// Acceptance checks from SRS section 8, run against the demo data.

async function signIn(page: Page, email: string) {
  await page.goto("/login");

  const button = page.getByRole("button", {
    name: "Sign in"
  });

  await expect(button).toBeEnabled();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("innovera-demo");
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await button.click();
}

function nav(page: Page) {
  return page.getByRole("complementary");
}

test.describe("login and role access (FR-01 to FR-04)", () => {
  test("invalid credentials show an error", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("admin@innovera.online");
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator(".login-form [role=alert]")).toContainText("valid email and password");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("disabled accounts cannot sign in", async ({ page }) => {
    await signIn(page, "operator@innovera.online");
    await expect(page.locator(".login-form [role=alert]")).toContainText("active account");
  });

  test("administrator gets the operations overview and every section", async ({ page }) => {
    await signIn(page, "admin@innovera.online");
    await expect(page.getByRole("heading", { level: 1, name: "Operations overview" })).toBeVisible();
    for (const link of ["Alerts", "Incidents", "Uptime and SLA", "Reports", "Users and roles", "Tenant settings"]) {
      await expect(nav(page).getByRole("link", { name: link })).toBeVisible();
    }
  });

  test("engineer gets operational pages but not administration", async ({ page }) => {
    await signIn(page, "perera@innovera.online");
    await expect(page.getByRole("heading", { level: 1, name: "Engineer dashboard" })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Alerts" })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Users and roles" })).toHaveCount(0);
    await page.goto("/users");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });

  test("management viewer gets read-only executive pages", async ({ page }) => {
    await signIn(page, "lead@innovera.online");
    await expect(page.getByRole("heading", { level: 1, name: "Executive dashboard" })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Reports" })).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Alerts" })).toHaveCount(0);
    await page.goto("/alerts");
    await expect(page.getByText("You don't have access to this page")).toBeVisible();
    await expect(page.getByRole("button", { name: /Acknowledge/ })).toHaveCount(0);
  });

  test("sign out returns to the login page and protects pages", async ({ page }) => {
    await signIn(page, "admin@innovera.online");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("alerts and incidents (FR-16 to FR-18)", () => {
  test("mock dashboard alert opens AI analysis for that alert", async ({ page }) => {
    await signIn(page, "perera@innovera.online");
    await page.evaluate(() => {
      const key = "innovera-ops-data";
      const ops = JSON.parse(localStorage.getItem(key)!);
      const alert = {
        id: "ALT-MOCK-001",
        deviceId: "dev-edge-switch-03",
        service: "Ping",
        severity: "Critical",
        status: "Open",
        source: "Nagios",
        message: "Mock alert: EDGE-SWITCH-03 is unreachable",
        observed: "100% packet loss",
        threshold: "> 50% loss for 2 min",
        triggeredAt: new Date().toISOString(),
      };
      ops.alerts = [alert, ...ops.alerts.filter((item: { id: string }) => item.id !== alert.id)];
      localStorage.setItem(key, JSON.stringify(ops));
    });
    await page.reload();

    await page.getByRole("link", { name: "Analyze ALT-MOCK-001" }).click();
    await expect(page).toHaveURL(/\/alert-analysis\?alertId=ALT-MOCK-001$/);
    await expect(page.getByRole("heading", { name: "Investigate this alert" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Context for alert ALT-MOCK-001" }))
      .toContainText("EDGE-SWITCH-03");
  });

  test("chat input grows up to four lines", async ({ page }) => {
    await signIn(page, "perera@innovera.online");
    await page.goto("/alert-analysis?alertId=ALT-0042");

    const input = page.getByLabel("Message about this alert");
    const oneLineHeight = await input.evaluate((element) => element.getBoundingClientRect().height);
    await input.fill("Line 1\nLine 2\nLine 3\nLine 4");
    await expect.poll(() => input.evaluate((element) => element.getBoundingClientRect().height))
      .toBeGreaterThan(oneLineHeight);
    const fourLineHeight = await input.evaluate((element) => element.getBoundingClientRect().height);

    await input.fill("Line 1\nLine 2\nLine 3\nLine 4\nLine 5");
    await expect.poll(() => input.evaluate((element) => element.getBoundingClientRect().height))
      .toBe(fourLineHeight);
  });

  test("long AI replies scroll inside the chat and keep the composer visible", async ({ page }) => {
    await signIn(page, "perera@innovera.online");
    await page.goto("/alert-analysis?alertId=ALT-0042");

    const answer = Array.from({ length: 80 }, (_, index) => `Long answer line ${index + 1}`).join("\n");
    await page.route("http://127.0.0.1:8081/api/ai/chat", async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "POST, OPTIONS",
            "access-control-allow-headers": "content-type",
          },
        });
        return;
      }
      await route.fulfill({
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ aiAvailable: true, answer, seconds: 0.1 }),
      });
    });

    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const pageScrollBefore = await page.evaluate(() => window.scrollY);
    await page.getByLabel("Message about this alert").fill("What should I check?");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.locator('[class*="assistantMessage"] p')).toContainText("Long answer line 80");

    const layout = await page.evaluate(() => {
      const conversation = document.querySelector('[class*="conversation"]')!;
      const composer = document.querySelector('[class*="composerArea"]')!;
      return {
        conversationCanScroll: conversation.scrollHeight > conversation.clientHeight,
        composerBottom: composer.getBoundingClientRect().bottom,
        viewportHeight: window.innerHeight,
        pageScroll: window.scrollY,
      };
    });
    expect(layout.conversationCanScroll).toBe(true);
    expect(layout.composerBottom).toBeLessThanOrEqual(layout.viewportHeight + 1);
    expect(layout.pageScroll).toBe(pageScrollBefore);
    await expect(page.getByLabel("Message about this alert")).toBeInViewport();
  });

  test("engineer filters alerts and acknowledges one", async ({ page }) => {
    await signIn(page, "perera@innovera.online");
    await nav(page).getByRole("link", { name: "Alerts" }).click();
    await page.getByLabel("Filter by severity").selectOption("Minor");
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await page.getByLabel("Filter by severity").selectOption("All severities");
    await page.getByLabel("Filter by device").selectOption({ label: "EDGE-SWITCH-03" });
    await expect(rows).toHaveCount(1);
    await page.getByRole("button", { name: "Acknowledge ALT-0042" }).click();
    const row = rows.filter({ hasText: "ALT-0042" });
    await expect(row).toContainText("Acknowledged");
    await expect(row).toContainText("by Ops Engineer 01");
    await row.getByRole("button", { name: "View details for ALT-0042" }).click();
    await expect(page.getByRole("dialog")).toContainText("Ops Engineer 01");
  });

  test("engineer creates an incident from an alert, assigns it and resolves it", async ({ page }) => {
    await signIn(page, "perera@innovera.online");
    await page.goto("/alerts");
    await page.getByRole("button", { name: "View details for ALT-0044" }).click();
    await page.getByRole("button", { name: "Create incident" }).click();
    await page.getByLabel("First note").fill("Checking the patch cable on Fa0/1.");
    await page.getByRole("button", { name: "Create incident" }).click();
    await expect(page.getByRole("status")).toContainText("Incident INC-0013 created");

    await page.goto("/incidents#INC-0013");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("ALT-0044");
    await expect(dialog).toContainText("Checking the patch cable");
    await dialog.getByLabel("Assigned to").selectOption({ label: "NOC Admin" });
    await dialog.getByLabel("Status").selectOption("Resolved");
    await dialog.getByLabel("Note").fill("Replaced the cable. Errors stopped.");
    await dialog.getByRole("button", { name: "Save update" }).click();
    await expect(dialog.locator(".timeline")).toContainText("Assigned to NOC Admin.");
    await expect(dialog.locator(".timeline")).toContainText("Status changed to Resolved.");
    await expect(dialog.locator(".timeline")).toContainText("Replaced the cable.");
  });
});

test.describe("reporting (FR-25 to FR-28)", () => {
  test("viewer downloads an availability report as CSV", async ({ page }) => {
    await signIn(page, "lead@innovera.online");
    await nav(page).getByRole("link", { name: "Reports" }).click();
    await expect(page.getByText("Period", { exact: true })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CSV" }).click()]);
    expect(download.suggestedFilename()).toBe("availability-and-sla-this-month.csv");
    const csv = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString("utf8"));
    expect(csv).toContain('"Device","Type","Site","Uptime %","Target %","Downtime (min)","SLA"');
    expect(csv).toContain('"EDGE-SWITCH-03"');
  });

  test("SLA page labels missed targets in text, not only color", async ({ page }) => {
    await signIn(page, "lead@innovera.online");
    await page.goto("/sla");
    const row = page.locator("tbody tr", { hasText: "EDGE-SWITCH-03" });
    await expect(row).toContainText("Missed");
  });
});

test("demo session refresh keeps the user signed in", async ({ page }) => {
  await signIn(page, "admin@innovera.online");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Expire the access token but keep the refresh window open, then reload.
  await page.evaluate(() => {
    const key = "innovera-session";
    const session = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...session, accessExpiresAt: Date.now() - 1000 }));
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Operations overview" })).toBeVisible();
  const renewed = await page.evaluate(() => JSON.parse(localStorage.getItem("innovera-session")!).accessExpiresAt);
  expect(renewed).toBeGreaterThan(Date.now());
});

test("real-time feed adds new alerts without a page refresh (SRS 6.2)", async ({ page }) => {
  await page.clock.install();

  await signIn(page, "perera@innovera.online");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Engineer dashboard"
    })
  ).toBeVisible();

  await nav(page).getByRole("link", {
    name: "Alerts"
  }).click();

  await expect(
    page.getByRole("button", {
      name: "Acknowledge ALT-0042"
    })
  ).toBeVisible();

  const alertRow = page.locator("tbody tr", {
    hasText: "ALT-0046"
  });

  await expect(alertRow).toHaveCount(0);

  await page.clock.runFor(46_000);

  await expect(alertRow).toContainText(
    "Uplink Gi1/0/1 utilisation above 85%"
  );

  await expect(page.getByRole("status")).toContainText(
    "New major alert ALT-0046"
  );
});
