const PLAN_CONFIG = {
  base: { label: 'Base', priceGbp: 15.99, checksLimit: 50 },
  pro: { label: 'Pro', priceGbp: 28.99, checksLimit: 200 },
  team: { label: 'Team', priceGbp: 99, checksLimit: 1000 }
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { plan } = req.body || {};
  if (!plan || !PLAN_CONFIG[plan]) {
    return res.status(400).json({ error: 'Invalid plan tier.' });
  }

  // TODO: Replace with stripe.checkout.sessions.create(...) when live keys & domain are ready
  return res.status(501).json({
    stubbed: true,
    plan,
    config: PLAN_CONFIG[plan],
    url: null,
    message: `Billing is not live yet. ${PLAN_CONFIG[plan].label} (£${PLAN_CONFIG[plan].priceGbp}/mo) will redirect to Stripe Checkout once keys are connected.`
  });
}
