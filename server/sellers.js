import { stripeSeller } from './stripe.js'

// Those who sell the full game, by name, as far as the server has their keys. What they sell is a sale, { source, account, isPaid }:
// the `source` names it among all sales of all sellers, and `isPaid` tells whether it still counts. One that was taken back never
// counts again, and may lack its account. A seller has
// - price(), what the full game costs there, as { amount, currency }, in the smallest unit of the currency
// - checkout(account), the address of the page where the account pays
// - sales(request), the sales that a message tells of, or null if it is not from the seller
export const sellersIn = (env, tools) => ({ ...(env.STRIPE_KEY && { stripe: stripeSeller(env, tools) }) })
