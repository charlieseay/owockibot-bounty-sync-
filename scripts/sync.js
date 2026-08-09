
// owockibot → GitHub Issues sync
// Polls the bounty board API and mirrors open bounties as GitHub Issues.
// Supports demo mode for first-run demonstration.

const https = require('https');
const http  = require('http');

const GITHUB_TOKEN  = process.env.GITHUB_TOKEN;
const GITHUB_REPO   = process.env.GITHUB_REPO;   // "owner/repo"
const DEMO_MODE     = process.env.DEMO_MODE === 'true';
const API_BASE      = process.env.OWOCKIBOT_API_URL || 'https://owockibot.xyz/api';

if (!GITHUB_TOKEN || !GITHUB_REPO) {
  console.error('Missing GITHUB_TOKEN or GITHUB_REPO');
  process.exit(1);
}

const MOCK_BOUNTIES = [
  {
    id: 'owk-001',
    title: 'Build an onchain reputation dashboard for contributors',
    description: 'Create a web dashboard that visualises a contributor\'s onchain reputation across owockibot bounties. Should show completed work, streaks, and category expertise. Stack is open — deploy to GitHub Pages or Vercel.',
    reward: 750,
    currency: 'USDC',
    deadline: offsetDate(14),
    category: 'Engineering',
    status: 'open',
    url: 'https://owockibot.xyz/bounty/owk-001',
    postedAt: offsetDate(-2),
  },
  {
    id: 'owk-002',
    title: 'Write a Twitter/X thread series on public goods funding',
    description: 'Produce a 5-part thread series covering the history and future of public goods funding in crypto. Each thread should be 10–15 tweets, well-sourced, and end with a clear CTA.\n\n**Thread topics to cover:**\n1. The history of public goods funding — from Gitcoin Grants to Protocol Guild\n2. Quadratic funding explained — how it works and why it matters\n3. Retroactive public goods funding (RetroPGF) — Optimism\'s model and results\n4. The future of public goods funding — onchain mechanisms and open problems\n5. How to get involved — resources, DAOs, and ways to contribute\n\n**Requirements:**\n- Each thread must be 10–15 tweets\n- Well-sourced with links to primary references\n- Ends with a clear call-to-action\n- Submit as a Google Doc or Notion page with each thread clearly separated',
    reward: 200,
    currency: 'USDC',
    deadline: offsetDate(21),
    category: 'Content',
    status: 'open',
    url: 'https://owockibot.xyz/bounty/owk-002',
    postedAt: offsetDate(-1),
  },
  {
    id: 'owk-003',
    title: 'Translate contributor docs into Portuguese (Brazil)',
    description: 'Translate the full owockibot contributor documentation into Brazilian Portuguese. Maintain all formatting, code examples, and links. Submit as a PR to the docs repo.',
    reward: 150,
    currency: 'USDC',
    deadline: offsetDate(10),
    category: 'Translation',
    status: 'open',
    url: 'https://owockibot.xyz/bounty/owk-003',
    postedAt: offsetDate(-3),
  },
  {
    id: 'owk-004',
    title: 'Design a contributor badge system (SVG assets)',
    description: 'Design a set of 8 contributor badges awarded for milestones. Deliver as optimised SVGs with a style guide.',
    reward: 400,
    currency: 'USDC',
    deadline: offsetDate(7),
    category: 'Design',
    status: 'open',
    url: 'https://owockibot.xyz/bounty/owk-004',
    postedAt: offsetDate(-1),
  },
  {
    id: 'owk-005',
    title: 'Security audit — bounty escrow smart contract',
    description: 'Perform a manual security review of the owockibot escrow contract on Base. Deliver a written report covering vulnerabilities found with severity ratings and recommendations.',
    reward: 1200,
    currency: 'USDC',
    deadline: offsetDate(30),
    category: 'Security',
    status: 'open',
    url: 'https://owockibot.xyz/bounty/owk-005',
    postedAt: offsetDate(-5),
  },
  {
    id: 'owk-006',
    title: 'Community call recap — June 2026',
    description: 'Write a detailed recap of the June 2026 owockibot community call. Include key decisions, action items, and a TL;DR summary.',
    reward: 75,
    currency: 'USDC',
    deadline: offsetDate(3),
    category: 'Content',
    status: 'claimed',
    claimedBy: '0xaBcD...1234',
    url: 'https://owockibot.xyz/bounty/owk-006',
    postedAt: offsetDate(-7),
  },
];

function offsetDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

function rewardTierLabel(reward) {
  if (reward >= 1000) return { name: 'reward: 💎 $1000+', color: '7c3aed', description: 'Bounty reward $1000 or above' };
  if (reward >= 500)  return { name: 'reward: 🥇 $500+',  color: '2563eb', description: 'Bounty reward $500–$999' };
  if (reward >= 200)  return { name: 'reward: 🥈 $200+',  color: '0891b2', description: 'Bounty reward $200–$499' };
  return                     { name: 'reward: 🥉 <$200',  color: '6b7280', description: 'Bounty reward under $200' };
}

const CATEGORY_COLORS = {
  Engineering: '6d28d9', Content: '0369a1', Design: 'be185d',
  Research: 'b45309', Security: 'dc2626', Translation: '047857',
};

function categoryLabel(cat) {
  return { name: `category: ${cat}`, color: CATEGORY_COLORS[cat] || '374151', description: `Bounty category: ${cat}` };
}

const STATUS_LABELS = {
  open:      { name: 'status: open',      color: '16a34a', description: 'Bounty is open for claims' },
  claimed:   { name: 'status: claimed',   color: 'd97706', description: 'Bounty has been claimed' },
  completed: { name: 'status: completed', color: '6b7280', description: 'Bounty has been completed' },
};

const OWOCKIBOT_LABEL = {
  name: 'owockibot',
  color: '00e887',
  description: 'Synced automatically from owockibot.xyz bounty board',
};

function githubRequest(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.github.com',
      path,
      method,
      headers: {
        'Authorization': `token ${GITHUB_TOKEN}`,
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'owockibot-sync/1.0',
        'Content-Type': 'application/json',
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = data ? JSON.parse(data) : {};
          if (res.statusCode >= 400) {
            reject(new Error(`GitHub API error ${res.statusCode}: ${JSON.stringify(parsed)}`));
          } else {
            resolve({ status: res.statusCode, data: parsed });
          }
        } catch (e) {
          reject(new Error(`Failed to parse GitHub response: ${e.message}`));
        }
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function fetchBounties() {
  if (DEMO_MODE) {
    console.log('[demo] Using mock bounty data');
    return MOCK_BOUNTIES;
  }

  return new Promise((resolve, reject) => {
    const url = new URL(`${API_BASE}/bounties`);
    const client = url.protocol === 'https:' ? https : http;

    const req = client.get(url.toString(), {
      headers: { 'User-Agent': 'owockibot-sync/1.0' },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`Failed to parse bounty API response: ${e.message}`));
        }
      });
    });

    req.on('error', reject);
    req.end();
  });
}

async function ensureLabel(owner, repo, label) {
  try {
    await githubRequest('GET', `/repos/${owner}/${repo}/labels/${encodeURIComponent(label.name)}`);
    // Label exists — update it to ensure color/description are current
    await githubRequest('PATCH', `/repos/${owner}/${repo}/labels/${encodeURIComponent(label.name)}`, {
      color: label.color,
      description: label.description,
    });
  } catch (err) {
    if (err.message.includes('404')) {
      // Label does not exist — create it
      await githubRequest('POST', `/repos/${owner}/${repo}/labels`, {
        name: label.name,
        color: label.color,
        description: label.description,
      });
      console.log(`[labels] Created label: ${label.name}`);
    } else {
      throw err;
    }
  }
}

async function ensureAllLabels(owner, repo, bounties) {
  const labelsToEnsure = [OWOCKIBOT_LABEL];

  for (const bounty of bounties) {
    labelsToEnsure.push(rewardTierLabel(bounty.reward));
    labelsToEnsure.push(categoryLabel(bounty.category));
    if (STATUS_LABELS[bounty.status]) {
      labelsToEnsure.push(STATUS_LABELS[bounty.status]);
    }
  }

  // Deduplicate by label name
  const seen = new Set();
  const unique = labelsToEnsure.filter((l) => {
    if (seen.has(l.name)) return false;
    seen.add(l.name);
    return true;
  });

  await Promise.all(unique.map((label) => ensureLabel(owner, repo, label)));
}

function buildIssueBody(bounty) {
  const lines = [
    `## [${bounty.id}] ${bounty.title}`,
    '',
    bounty.description,
    '',
    '---',
    '',
    `| Field    | Value |`,
    `|----------|-------|`,
    `| 💰 Reward  | **${bounty.reward} ${bounty.currency}** |`,
    `| 📁 Category | ${bounty.category} |`,
    `| 📅 Deadline | ${bounty.deadline} |`,
    `| 🔖 Status   | ${bounty.status} |`,
    `| 🗓 Posted   | ${bounty.postedAt} |`,
  ];

  if (bounty.claimedBy) {
    lines.push(`| 👤 Claimed By | \`${bounty.claimedBy}\` |`);
  }

  lines.push('');
  lines.push(`🔗 **[View on owockibot.xyz](${bounty.url})**`);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('> _This issue is synced automatically from the [owockibot.xyz](https://owockibot.xyz) bounty board. Do not edit manually — changes will be overwritten on the next sync._');

  return lines.join('\n');
}

async function listOwockibotIssues(owner, repo) {
  const perPage = 100;
  let page = 1;
  const all = [];

  while (true) {
    const { data } = await githubRequest(
      'GET',
      `/repos/${owner}/${repo}/issues?labels=owockibot&state=all&per_page=${perPage}&page=${page}`
    );

    if (!Array.isArray(data) || data.length === 0) break;
    all.push(...data);
    if (data.length < perPage) break;
    page++;
  }

  return all;
}

async function syncBounty(owner, repo, bounty, existingIssues) {
  const title = `[owockibot] ${bounty.title}`;
  const body  = buildIssueBody(bounty);

  const labelNames = [
    OWOCKIBOT_LABEL.name,
    rewardTierLabel(bounty.reward).name,
    categoryLabel(bounty.category).name,
  ];
  if (STATUS_LABELS[bounty.status]) {
    labelNames.push(STATUS_LABELS[bounty.status].name);
  }

  // Find existing issue by matching the bounty ID in the title
  const existing = existingIssues.find((i) => i.title === title);

  if (existing) {
    // Update if body or labels have changed
    const needsUpdate =
      existing.body !== body ||
      !labelNames.every((l) => existing.labels.some((el) => el.name === l));

    if (needsUpdate) {
      await githubRequest('PATCH', `/repos/${owner}/${repo}/issues/${existing.number}`, {
        title,
        body,
        labels: labelNames,
        state: bounty.status === 'completed' ? 'closed' : 'open',
      });
      console.log(`[sync] Updated issue #${existing.number}: ${title}`);
    } else {
      console.log(`[sync] No changes for issue #${existing.number}: ${title}`);
    }
  } else {
    const { data } = await githubRequest('POST', `/repos/${owner}/${repo}/issues`, {
      title,
      body,
      labels: labelNames,
    });
    console.log(`[sync] Created issue #${data.number}: ${title}`);

    // Close immediately if already completed
    if (bounty.status === 'completed') {
      await githubRequest('PATCH', `/repos/${owner}/${repo}/issues/${data.number}`, {
        state: 'closed',
      });
    }
  }
}

async function main() {
  const [owner, repo] = GITHUB_REPO.split('/');
  if (!owner || !repo) {
    console.error('GITHUB_REPO must be in "owner/repo" format');
    process.exit(1);
  }

  console.log(`[sync] Starting sync → ${owner}/${repo} (demo=${DEMO_MODE})`);

  let bounties;
  try {
    bounties = await fetchBounties();
  } catch (err) {
    console.error(`[sync] Failed to fetch bounties: ${err.message}`);
    process.exit(1);
  }

  console.log(`[sync] Fetched ${bounties.length} bounties`);

  try {
    await ensureAllLabels(owner, repo, bounties);
  } catch (err) {
    console.error(`[sync] Failed to ensure labels: ${err.message}`);
    process.exit(1);
  }

  let existingIssues;
  try {
    existingIssues = await listOwockibotIssues(owner, repo);
    console.log(`[sync] Found ${existingIssues.length} existing owockibot issues`);
  } catch (err) {
    console.error(`[sync] Failed to list existing issues: ${err.message}`);
    process.exit(1);
  }

  // Sync each bounty sequentially to avoid rate-limit issues
  for (const bounty of bounties) {
    try {
      await syncBounty(owner, repo, bounty, existingIssues);
    } catch (err) {
      console.error(`[sync] Failed to sync bounty ${bounty.id}: ${err.message}`);
    }
  }

  console.log('[sync] Done.');
}

main().catch((err) => {
  console.error(`[sync] Unhandled error: ${err.message}`);
  process.exit(1);
});
