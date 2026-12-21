export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization token' });
  }

  const token = authHeader.split(' ')[1];
  const supabaseUrl = process.env.SUPABASE_URL || 'https://jxdnesvlwvmdbfwjzfga.supabase.co';
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || 'sb_publishable_t3ivgTlGaqQK2T6WhXKB3Q_WvMZW0zr';
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}` }
    });
    if (!userRes.ok) return res.status(401).json({ error: 'Unauthorized session' });
    const user = await userRes.json();

    const { action, reason, feedback } = req.body || {};

    if (action === 'cancel') {
      const dbHeaders = supabaseServiceKey
        ? {
            apikey: supabaseServiceKey,
            Authorization: `Bearer ${supabaseServiceKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal'
          }
        : {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal'
          };

      const patchRes = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}`, {
        method: 'PATCH',
        headers: dbHeaders,
        body: JSON.stringify({ subscription_status: 'canceled' })
      });

      if (!patchRes.ok) {
        return res.status(500).json({ error: 'Could not update subscription status.' });
      }

      console.log('Cancellation feedback stub:', { userId: user.id, reason, feedback });

      return res.status(200).json({
        canceled: true,
        stubbed: true,
        subscription_status: 'canceled',
        message: 'Subscription canceled. You keep access until the end of your billing period.'
      });
    }

    // TODO: Replace with stripe.billingPortal.sessions.create(...) when live keys are ready
    return res.status(501).json({
      stubbed: true,
      url: null,
      message: 'Stripe Customer Portal will open here once live Stripe keys are connected.'
    });
  } catch (err) {
    console.error('Portal API Error:', err);
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
