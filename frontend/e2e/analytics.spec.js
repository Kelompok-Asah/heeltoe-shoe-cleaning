import { expect, test } from '@playwright/test'

async function login(page, username, password) {
  await page.goto('/login')
  await page.getByLabel(/username/i).fill(username)
  await page.getByLabel(/password/i).fill(password)
  await page.getByRole('button', { name: /masuk|login/i }).click()
  await page.waitForURL(/\/app\//)
}

test.describe('Dashboard Analitik Bisnis — Mode Cerita & Detail Lengkap', () => {
  test('frontoffice melihat mode Cerita (bab 1–4) tanpa bab 5 atau teks Rp', async ({ page }) => {
    await login(page, 'fo', 'fo123')
    await page.goto('/app/analitik')

    await expect(page.getByRole('heading', { name: /cerita bisnis heeltoe/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /apa yang paling laku/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /kapan paling ramai/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /apakah kita menepati janji/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /yang perlu dikerjakan sekarang/i })).toBeVisible()

    await expect(page.getByRole('heading', { name: /pelanggan & pemasukan/i })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: /perbarui data/i })).toHaveCount(0)

    const bodyText = await page.locator('#view').innerText()
    expect(/\bRp\b/i.test(bodyText)).toBeFalsy()
  })

  test('backoffice melihat bab 5, perubahan periode, dan mode Detail lengkap', async ({ page }) => {
    await login(page, 'bo', 'bo123')
    await page.goto('/app/analitik')

    await expect(page.getByRole('heading', { name: /pelanggan & pemasukan/i })).toBeVisible()

    const respPromise = page.waitForResponse(
      (res) => res.url().includes('/api/analytics/story') && res.status() === 200
    )
    await page.getByRole('button', { name: '7 hari' }).click()
    const resp = await respPromise
    expect(resp.ok()).toBeTruthy()

    await page.getByRole('tab', { name: /detail lengkap/i }).click()
    await expect(page.getByRole('heading', { name: /pembagian kerja tim/i })).toBeVisible()
  })
})
