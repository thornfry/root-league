import { test, expect } from './support/fixtures'
import { signInAs, expectNoHorizontalScroll } from './support/browser'
import { withDatabase } from './support/database'
import { addToRoster, configureSeason, createPeople } from './support/scenario'

test('S08: prospects see their factions on Home without a table layout', async ({ page }) => {
  await withDatabase(async db => {
    await configureSeason(db)
    const ids = await createPeople(db, ['Delaney'])
    await addToRoster(db, ids, 'league', ['Delaney'])
  })
  await signInAs(page, 'player')
  await page.goto('/pairings')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Your factions' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'See the layout' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /^Table \d+/ })).toHaveCount(0)
  await expectNoHorizontalScroll(page)
})
