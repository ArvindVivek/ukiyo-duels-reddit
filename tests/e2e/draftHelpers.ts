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

/** The whole draft, to versus: keeps picking whenever it is your turn until "Start the duel" shows,
 *  so it holds however many rounds are yours. `choices` are used in turn (0 or 1 each). */
export async function draftToVersus(page: Page, choices: readonly number[] = [0, 1, 0]) {
  const start = page.getByRole('button', { name: 'Start the duel' });
  const yourTurn = page.getByRole('button', { name: 'Tap a card to choose' });
  for (let i = 0; ; i++) {
    await expect(start.or(yourTurn)).toBeVisible({ timeout: 15_000 });
    if (await start.isVisible()) return;
    expect(i, 'the draft never reached versus').toBeLessThan(6);
    await keepOne(page, choices[i % choices.length]);
    await expect(yourTurn).toBeHidden();
  }
}
