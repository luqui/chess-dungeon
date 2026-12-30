const [FREE, PAID] = ['free', 'paid']

// What each feature that could be sold takes. All that is not listed is free.
export const OFFERS = { 'choose a level': FREE }

export function mayUse(feature, { hasPaid = false, offers = OFFERS } = {}) {
  if (![FREE, PAID].includes(offers[feature])) throw new Error(`there is no offer for ${feature}`)
  return hasPaid || offers[feature] === FREE
}
