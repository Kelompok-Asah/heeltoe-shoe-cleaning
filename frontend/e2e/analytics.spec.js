import { expect, test } from '@playwright/test'

async function login(page, username, password) {
  await page.goto('/login')
  await page.getByLabel(/username/i).fill(username)
  await page.getByLabel(/password/i).fill(password)
  await page.getByRole('button', { name: /masuk|login/i }).click()
  await page.waitForURL(/\/app\//)
}

test.describe('Dashboard Analitik Bisnis', () => {
  test('frontoffice melihat analitik operasional tanpa kartu uang/rating', async ({ page }) => {
    await login(page, 'fo', 'fo123')
    await page.goto('/app/analitik')

    await expect(page.getByRole('heading', { name: /analitik bisnis/i })).toBeVisible()
    await expect(page.getByText('Order masuk')).toBeVisible()
    await expect(page.getByText('Pasang sepatu dikerjakan')).toBeVisible()

    // Kartu keuangan, rating, dan tab Perbarui data tidak boleh muncul untuk frontoffice
    await expect(page.getByText('Perkiraan pemasukan dari layanan')).toHaveCount(0)
    await expect(page.getByText('Rating rata-rata')).toHaveCount(0)
    await expect(page.getByRole('tab', { name: /perbarui data/i })).toHaveCount(0)
  })

  test('backoffice melihat kartu uang, rating, dan mengubah filter memperbarui tampilan', async ({ page }) => {
    await login(page, 'bo', 'bo123')
    await page.goto('/app/analitik')

    await expect(page.getByRole('heading', { name: /analitik bisnis/i })).toBeVisible()
    await expect(page.getByText('Perkiraan pemasukan dari layanan')).toBeVisible()
    await expect(page.getByText('Rating rata-rata')).toBeVisible()
    await expect(page.getByRole('tab', { name: /perbarui data/i })).toBeVisible()

    // Ubah filter preset ke 7 hari dan pastikan request overview dipanggil ulang
    const respPromise = page.waitForResponse(
      (res) => res.url().includes('/api/analytics/overview') && res.status() === 200
    )
    await page.getByRole('button', { name: '7 hari' }).click()
    const resp = await respPromise
    expect(resp.ok()).toBeTruthy()
  })
})
