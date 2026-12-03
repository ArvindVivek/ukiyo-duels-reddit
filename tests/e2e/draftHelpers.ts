// Shared by the specs that need a finished draft: your three picks, each waiting for the screen to
// play back the rival's answer before the next one.
import { expect, type Page } from '@playwright/test';

/** Keeps `choice` (0 or 1) in one of your rounds: tap the card, then the Keep button. */
export async function keepOne(page: Page, choice = 0) {
  const offer = page.getByRole('group', { name: 'Cards on offer' }).getByRole('button');
  await expect(page.getByRole('button', { name: 'Tap a card to choose' })).toBeDisabled({ timeout: 15_000 });
  await offer.nth(choice).click();
  const keep = page.getByRole('button', { name: /^Keep / });
  await expect(keep).toBeEnabled();
  await keep.click();
}

/** The whole draft: three picks of yours, the rival's three play out by themselves, then versus. */
export async function draftThree(page: Page, choices: readonly number[] = [0, 1, 0]) {
  for (const c of choices) await keepOne(page, c);
  await expect(page.getByRole('button', { name: 'Start the duel' })).toBeVisible({ timeout: 15_000 });
}
