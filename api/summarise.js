const ALLOWED_ORIGINS = [
  'https://double-check-kohl.vercel.app',
  'http://localhost:3000'
];

const MAX_CONTRACT_CHARS = 30000;

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing or invalid authorization token' });
    }

    const token = authHeader.split(' ')[1];
    const supabaseUrl = process.env.SUPABASE_URL || 'https://jxdnesvlwvmdbfwjzfga.supabase.co';
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || 'sb_publishable_t3ivgTlGaqQK2T6WhXKB3Q_WvMZW0zr';

    const supabaseHeaders = {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`
    };

    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: supabaseHeaders
    });

    if (!userRes.ok) {
      return res.status(401).json({ error: 'Unauthorized session' });
    }

    const user = await userRes.json();
    if (!user || !user.id) {
      return res.status(401).json({ error: 'Unauthorized session' });
    }

    const { text } = req.body || {};
    if (typeof text !== 'string' || text.trim().length < 10) {
      return res.status(400).json({ error: 'Please provide valid contract text to summarize (minimum 10 characters).' });
    }

    if (text.length > MAX_CONTRACT_CHARS) {
      return res.status(413).json({
        error: `Document is too long (${text.length.toLocaleString()} characters). Maximum allowed is ${MAX_CONTRACT_CHARS.toLocaleString()} characters.`
      });
    }

    const [profileRes, summariesRes] = await Promise.all([
      fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=*`, {
        headers: supabaseHeaders
      }),
      fetch(`${supabaseUrl}/rest/v1/summaries?user_id=eq.${user.id}&select=id`, {
        headers: supabaseHeaders
      })
    ]);

    const profiles = profileRes.ok ? await profileRes.json() : [];
    const profile = Array.isArray(profiles) ? profiles[0] : null;

    if (summariesRes.ok) {
      const summaries = await summariesRes.json();
      if (Array.isArray(summaries)) {
        const planName = String(profile?.plan || profile?.tier || 'basic').toLowerCase();
        const maxBoxes = Number(profile?.box_limit) || (planName.includes('team') || planName.includes('pro') ? 8 : 4);

        if (summaries.length >= maxBoxes) {
          return res.status(403).json({
            error: `You have reached your ${maxBoxes}-box storage limit. Delete an existing summary or upgrade your plan to generate more.`
          });
        }
      }
    }

    const groqApiKey = process.env.GROQ_API_KEY;
    if (!groqApiKey) {
      return res.status(500).json({ error: 'Groq API key not configured on server environment variables.' });
    }

    const aiResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${groqApiKey}`
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        messages: [
          {
            role: 'system',
            content: 'You are an expert legal AI assistant. Analyze the provided legal text and return a JSON object with two fields: "title" (a concise professional title for the agreement) and "executiveSummary" (a clear, plain-English summary outlining key obligations, risks, and terms). Return ONLY valid JSON.'
          },
          {
            role: 'user',
            content: text
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.3
      })
    });

    if (!aiResponse.ok) {
      const errData = await aiResponse.text();
      console.error('AI API Error:', errData);
      throw new Error('Failed to generate summary from AI model.');
    }

    const aiData = await aiResponse.json();
    const content = aiData.choices?.[0]?.message?.content;

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (e) {
      parsed = {
        title: 'Legal Contract Summary',
        executiveSummary: content || 'Summary generated successfully.'
      };
    }

    return res.status(200).json({ parsed });

  } catch (err) {
    console.error('Summarise API Error:', err);
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
