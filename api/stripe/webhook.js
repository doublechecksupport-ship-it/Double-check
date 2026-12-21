export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const signature = req.headers['stripe-signature'];
  if (!signature) {
    return res.status(400).json({ error: 'Missing stripe-signature header.' });
  }

  // TODO: Verify signature with STRIPE_WEBHOOK_SECRET and update public.profiles
  return res.status(200).json({
    received: true,
    stubbed: true,
    message: 'Webhook stub accepted; live Stripe verification not yet enabled.'
  });
}
