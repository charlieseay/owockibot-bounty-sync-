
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
    description: 'Produce a 5-part thread series covering the history and future of public goods funding in crypto. Each thread should be 10–15 tweets, well-sourced, and end with a clear CTA.',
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
        'Authorization': `Bearer ${GITHUB_TOKEN}`,
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'owockibot-sync/1.0',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = data ? JSON.parse(data) : {};
          if (res.statusCode >= 400) {
            reject(new Error(`GitHub API ${res.statusCode}: ${JSON.stringify(parsed)}`));
          } else {
            resolve({ status: res.statusCode, data: parsed });
          }
        } catch (e) {
          reject(new Error(`Failed to parse GitHub response: ${e.message}`));
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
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
    const lib = url.protocol === 'https:' ? https : http;

    const req = lib.get(url.toString(), {
      headers: { 'User-Agent': 'owockibot-sync/1.0' },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          console.warn('Failed to parse bounty API response, falling back to mock data');
          resolve(MOCK_BOUNTIES);
        }
      });
    });

    req.on('error', (err) => {
      console.warn(`Bounty API unreachable (${err.message}), falling back to mock data`);
      resolve(MOCK_BOUNTIES);
    });

    req.end();
  });
}

async function ensureLabel(owner, repo, labelDef) {
  try {
    await githubRequest('GET', `/repos/${owner}/${repo}/labels/${encodeURIComponent(labelDef.name)}`);
    // Label exists — update it in case color/description changed
    await githubRequest('PATCH', `/repos/${owner}/${repo}/labels/${encodeURIComponent(labelDef.name)}`, {
      color: labelDef.color,
      description: labelDef.description,
    });
  } catch {
    // Label doesn't exist — create it
    try {
      await githubRequest('POST', `/repos/${owner}/${repo}/labels`, {
        name: labelDef.name,
        color: labelDef.color,
        description: labelDef.description,
      });
      console.log(`  Created label: ${labelDef.name}`);
    } catch (err) {
      console.warn(`  Could not create label "${labelDef.name}": ${err.message}`);
    }
  }
}

function buildIssueBody(bounty) {
  const lines = [
    `> 🤖 This issue is automatically synced from [owockibot.xyz](${bounty.url})`,
    '',
    `**Reward:** ${bounty.reward} ${bounty.currency}`,
    `**Category:** ${bounty.category}`,
    `**Status:** ${bounty.status}`,
    `**Deadline:** ${bounty.deadline}`,
    `**Posted:** ${bounty.postedAt}`,
    ...(bounty.claimedBy ? [`**Claimed by:** ${bounty.claimedBy}`] : []),
    '',
    '---',
    '',
    bounty.description,
    '',
    '---',
    '',
    `🔗 [View on owockibot.xyz](${bounty.url})`,
    '',
    `<!-- owockibot-id: ${bounty.id} -->`,
  ];
  return lines.join('\n');
}

async function getExistingIssues(owner, repo) {
  const issues = [];
  let page = 1;

  while (true) {
    const { data } = await githubRequest(
      'GET',
      `/repos/${owner}/${repo}/issues?labels=owockibot&state=all&per_page=100&page=${page}`
    );
    if (!Array.isArray(data) || data.length === 0) break;
    issues.push(...data);
    if (data.length < 100) break;
    page++;
  }

  return issues;
}

function extractBountyId(issue) {
  const match = (issue.body || '').match(/<!--\s*owockibot-id:\s*(\S+)\s*-->/);
  return match ? match[1] : null;
}

async function syncBounty(owner, repo, bounty, existingIssues) {
  const existing = existingIssues.find((i) => extractBountyId(i) === bounty.id);
  const labelNames = [
    OWOCKIBOT_LABEL.name,
    categoryLabel(bounty.category).name,
    rewardTierLabel(bounty.reward).name,
    STATUS_LABELS[bounty.status]?.name || STATUS_LABELS.open.name,
  ];

  const issueState = bounty.status === 'completed' ? 'closed' : 'open';
  const body = buildIssueBody(bounty);

  if (!existing) {
    // Create new issue
    const { data } = await githubRequest('POST', `/repos/${owner}/${repo}/issues`, {
      title: bounty.title,
      body,
      labels: labelNames,
    });
    console.log(`  ✅ Created issue #${data.number}: ${bounty.title}`);
  } else {
    // Update existing issue if anything changed
    const needsUpdate =
      existing.title !== bounty.title ||
      existing.state !== issueState ||
      !(existing.body || '').includes(`owockibot-id: ${bounty.id}`);

    if (needsUpdate) {
      await githubRequest('PATCH', `/repos/${owner}/${repo}/issues/${existing.number}`, {
        title: bounty.title,
        body,
        state: issueState,
        labels: labelNames,
      });
      console.log(`  🔄 Updated issue #${existing.number}: ${bounty.title}`);
    } else {
      // Always sync labels even if body unchanged
      await githubRequest('PUT', `/repos/${owner}/${repo}/issues/${existing.number}/labels`, {
        labels: labelNames,
      });
      console.log(`  ⏭  No changes for issue #${existing.number}: ${bounty.title}`);
    }
  }
}

async function main() {
  const [owner, repo] = GITHUB_REPO.split('/');
  if (!owner || !repo) {
    console.error('GITHUB_REPO must be in "owner/repo" format');
    process.exit(1);
  }

  console.log(`\n🤖 owockibot sync → ${owner}/${repo}${DEMO_MODE ? ' [DEMO MODE]' : ''}\n`);

  // 1. Fetch bounties
  console.log('📡 Fetching bounties…');
  const bounties = await fetchBounties();
  console.log(`   Found ${bounties.length} bounties\n`);

  // 2. Ensure all required labels exist
  console.log('🏷  Ensuring labels…');
  const allLabels = [
    OWOCKIBOT_LABEL,
    ...Object.values(STATUS_LABELS),
    ...Object.keys(CATEGORY_COLORS).map(categoryLabel),
    rewardTierLabel(0),
    rewardTierLabel(200),
    rewardTierLabel(500),
    rewardTierLabel(1000),
  ];
  for (const label of allLabels) {
    await ensureLabel(owner, repo, label);
  }
  console.log('');

  // 3. Load existing owockibot issues
  console.log('📋 Loading existing issues…');
  const existingIssues = await getExistingIssues(owner, repo);
  console.log(`   Found ${existingIssues.length} existing owockibot issue(s)\n`);

  // 4. Sync each bounty
  console.log('🔄 Syncing bounties…');
  for (const bounty of bounties) {
    await syncBounty(owner, repo, bounty, existingIssues);
  }

  console.log('\n✅ Sync complete!\n');
}

main().catch((err) => {
  console.error('Fatal error:', err.message);
  process.exit(1);
});
