const ALLOWED_ORIGINS = [
  'https://double-check-kohl.vercel.app',
  'http://localhost:3000'
];

const MAX_CONTRACT_CHARS = 30000;

const BOX_KEYS = [
  'overview',
  'obligations',
  'payments',
  'termAndDeadlines',
  'termination',
  'liabilityAndRisk',
  'ipAndData',
  'redFlags'
];

function normalizeEightBoxes(parsed, fallbackSummaryText) {
  const sourceBoxes = parsed?.boxes && typeof parsed.boxes === 'object' ? parsed.boxes : {};

  const defaults = {
    overview: parsed?.executiveSummary || parsed?.detailedParagraph || fallbackSummaryText || 'No overview provided.',
    obligations: 'Review primary duties, deliverables, and performance standards before signing.',
    payments: 'Verify amounts, billing intervals, deposits, late fees, and refund rules.',
    termAndDeadlines: 'Check start dates, fixed terms, renewal cutoffs, and notice windows.',
    termination: 'Review termination triggers, notice periods, and early-exit consequences.',
    liabilityAndRisk: 'Check liability caps, exclusions, indemnities, and risk allocation.',
    ipAndData: 'Verify intellectual property ownership, confidentiality rules, and data handling.',
    redFlags: 'Confirm ambiguous wording, auto-renewals, or one-sided terms carefully.'
  };

  const normalized = {};
  for (const key of BOX_KEYS) {
    const val = sourceBoxes[key];
    if (Array.isArray(val)) {
      normalized[key] = val.filter(Boolean).join(' ');
    } else if (typeof val === 'string' && val.trim()) {
      normalized[key] = val.trim();
    } else {
      normalized[key] = defaults[key];
    }
  }

  return normalized;
}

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
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    const userHeaders = {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`
    };

    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: userHeaders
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
      return res.status(400).json({ error: 'Please provide valid contract text to summarise (minimum 10 characters).' });
    }

    if (text.length > MAX_CONTRACT_CHARS) {
      return res.status(413).json({
        error: `Document is too long (${text.length.toLocaleString()} characters). Maximum allowed is ${MAX_CONTRACT_CHARS.toLocaleString()} characters.`
      });
    }

    // Use service role key for reading/updating usage when configured; otherwise fall back to the user token
    const dbHeaders = supabaseServiceKey
      ? {
          apikey: supabaseServiceKey,
          Authorization: `Bearer ${supabaseServiceKey}`,
          'Content-Type': 'application/json'
        }
      : {
          ...userHeaders,
          'Content-Type': 'application/json'
        };

    const profileRes = await fetch(
      `${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=plan_tier,checks_used,checks_limit,subscription_status`,
      { headers: dbHeaders }
    );

    if (!profileRes.ok) {
      return res.status(500).json({ error: 'Could not load account usage limits.' });
    }

    const profiles = await profileRes.json();
    const profile = Array.isArray(profiles) ? profiles[0] : null;
    const planTier = String(profile?.plan_tier || 'free').toLowerCase();
    const checksUsed = Number(profile?.checks_used ?? 0);
    const checksLimit = Number(profile?.checks_limit ?? 3);

    if (checksUsed >= checksLimit) {
      return res.status(402).json({
        code: 'PAYWALL_LIMIT_REACHED',
        error:
          planTier === 'free'
            ? 'You have used all 3 free trial document checks. Upgrade to continue.'
            : 'You have reached your plan check limit. Upgrade to continue.',
        plan_tier: planTier,
        checks_used: checksUsed,
        checks_limit: checksLimit
      });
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
            content: [
              'You are an expert legal AI assistant. Analyze the provided legal text and return ONLY valid JSON with this exact structure:',
              '{',
              '  "title": "Concise title of the agreement",',
              '  "detailedParagraph": "One tight, high-signal paragraph packed with concrete facts, figures, dates, obligations, renewal/termination rules, and risks—zero filler or fluff.",',
              '  "executiveSummary": "Same high-signal paragraph as detailedParagraph",',
              '  "boxes": {',
              '    "overview": "What this agreement is and who the parties are",',
              '    "obligations": "Key responsibilities, deliverables, and ongoing duties",',
              '    "payments": "Fees, billing schedule, deposits, late charges, or refunds",',
              '    "termAndDeadlines": "Duration, start date, auto-renewal, and notice deadlines",',
              '    "termination": "How either party can end the agreement and early exit rules",',
              '    "liabilityAndRisk": "Liability caps, indemnities, disclaimers, and risk allocation",',
              '    "ipAndData": "Intellectual property ownership, confidentiality, and data protection",',
              '    "redFlags": "Unusual clauses, strict penalties, or points to double check"',
              '  }',
              '}'
            ].join('\n')
          },
          {
            role: 'user',
            content: text
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.25
      })
    });

    if (!aiResponse.ok) {
      const errData = await aiResponse.text();
      console.error('AI API Error:', errData);
      throw new Error('Failed to generate summary from AI model.');
    }

    const aiData = await aiResponse.json();
    const content = aiData.choices?.[0]?.message?.content || '';

    let rawParsed = {};
    try {
      rawParsed = JSON.parse(content);
    } catch {
      rawParsed = {
        title: 'Legal Contract Summary',
        detailedParagraph: content || 'Summary generated successfully.'
      };
    }

    const boxes = normalizeEightBoxes(rawParsed, content);
    const title = typeof rawParsed.title === 'string' && rawParsed.title.trim()
      ? rawParsed.title.trim()
      : 'Legal Contract Summary';

    const detailedParagraph =
      (typeof rawParsed.detailedParagraph === 'string' && rawParsed.detailedParagraph.trim()) ||
      (typeof rawParsed.executiveSummary === 'string' && rawParsed.executiveSummary.trim()) ||
      boxes.overview;

    const parsed = {
      title,
      detailedParagraph,
      executiveSummary: detailedParagraph,
      boxes
    };

    // Increment checks_used ONLY after a successful AI check
    const nextUsed = checksUsed + 1;
    const updateRes = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}`, {
      method: 'PATCH',
      headers: {
        ...dbHeaders,
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({ checks_used: nextUsed })
    });

    if (!updateRes.ok) {
      console.error('Failed to increment checks_used:', await updateRes.text());
    }

    return res.status(200).json({
      parsed,
      usage: {
        plan_tier: planTier,
        checks_used: nextUsed,
        checks_limit: checksLimit
      }
    });

  } catch (err) {
    console.error('Summarise API Error:', err);
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
