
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
        'Authorization': `token ${GITHUB_TOKEN}`,
        'User-Agent': 'owockibot-sync/1.0',
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = data ? JSON.parse(data) : null;
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            reject(new Error(`GitHub API error ${res.statusCode}: ${JSON.stringify(parsed)}`));
          }
        } catch (e) {
          reject(new Error(`Failed to parse response: ${e.message}`));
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
    console.log('Demo mode: using mock bounties');
    return MOCK_BOUNTIES;
  }

  return new Promise((resolve, reject) => {
    const url = new URL(`${API_BASE}/bounties`);
    const client = url.protocol === 'https:' ? https : http;

    const options = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method: 'GET',
      headers: { 'Accept': 'application/json' },
    };

    const req = client.request(options, (res) => {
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

const [owner, repo] = GITHUB_REPO.split('/');

async function ensureLabel(label) {
  try {
    await githubRequest('GET', `/repos/${owner}/${repo}/labels/${encodeURIComponent(label.name)}`);
    // Label exists — update it to keep color/description in sync
    await githubRequest('PATCH', `/repos/${owner}/${repo}/labels/${encodeURIComponent(label.name)}`, {
      color: label.color,
      description: label.description,
    });
  } catch (err) {
    if (err.message.includes('404')) {
      await githubRequest('POST', `/repos/${owner}/${repo}/labels`, {
        name: label.name,
        color: label.color,
        description: label.description,
      });
      console.log(`  Created label: ${label.name}`);
    } else {
      throw err;
    }
  }
}

function buildIssueBody(bounty) {
  const lines = [
    `**Bounty ID:** \`${bounty.id}\``,
    `**Reward:** ${bounty.reward} ${bounty.currency}`,
    `**Category:** ${bounty.category}`,
    `**Status:** ${bounty.status}`,
    `**Posted:** ${bounty.postedAt}`,
    `**Deadline:** ${bounty.deadline}`,
    '',
    '---',
    '',
    bounty.description,
    '',
    '---',
    '',
    `🔗 [View on owockibot.xyz](${bounty.url})`,
  ];

  if (bounty.status === 'claimed' && bounty.claimedBy) {
    lines.splice(5, 0, `**Claimed by:** \`${bounty.claimedBy}\``);
  }

  return lines.join('\n');
}

async function getExistingIssues() {
  const issues = [];
  let page = 1;
  while (true) {
    const batch = await githubRequest(
      'GET',
      `/repos/${owner}/${repo}/issues?labels=owockibot&state=all&per_page=100&page=${page}`
    );
    if (!batch || batch.length === 0) break;
    issues.push(...batch);
    if (batch.length < 100) break;
    page++;
  }
  return issues;
}

function findBountyIdInBody(body) {
  if (!body) return null;
  const match = body.match(/\*\*Bounty ID:\*\*\s+`([^`]+)`/);
  return match ? match[1] : null;
}

async function syncBounty(bounty, existingIssues) {
  const labels = [
    OWOCKIBOT_LABEL.name,
    categoryLabel(bounty.category).name,
    rewardTierLabel(bounty.reward).name,
    STATUS_LABELS[bounty.status] ? STATUS_LABELS[bounty.status].name : 'status: open',
  ];

  const title = `[owockibot] ${bounty.title}`;
  const body  = buildIssueBody(bounty);

  const existing = existingIssues.find((i) => findBountyIdInBody(i.body) === bounty.id);

  if (existing) {
    const desiredState = (bounty.status === 'completed') ? 'closed' : 'open';
    await githubRequest('PATCH', `/repos/${owner}/${repo}/issues/${existing.number}`, {
      title,
      body,
      labels,
      state: desiredState,
    });
    console.log(`  Updated issue #${existing.number} for ${bounty.id}`);
  } else {
    if (bounty.status === 'completed') {
      console.log(`  Skipping completed bounty ${bounty.id} (no existing issue)`);
      return;
    }
    const created = await githubRequest('POST', `/repos/${owner}/${repo}/issues`, {
      title,
      body,
      labels,
    });
    console.log(`  Created issue #${created.number} for ${bounty.id}`);
  }
}

async function main() {
  console.log(`owockibot sync starting — repo: ${GITHUB_REPO}, demo: ${DEMO_MODE}`);

  // Ensure all labels exist
  const allLabels = [
    OWOCKIBOT_LABEL,
    ...Object.values(STATUS_LABELS),
    ...['Engineering', 'Content', 'Design', 'Research', 'Security', 'Translation'].map(categoryLabel),
    rewardTierLabel(1200),
    rewardTierLabel(750),
    rewardTierLabel(200),
    rewardTierLabel(75),
  ];

  // Deduplicate by name
  const seen = new Set();
  const uniqueLabels = allLabels.filter((l) => {
    if (seen.has(l.name)) return false;
    seen.add(l.name);
    return true;
  });

  console.log('Ensuring labels exist...');
  for (const label of uniqueLabels) {
    await ensureLabel(label);
  }

  console.log('Fetching bounties...');
  const bounties = await fetchBounties();
  console.log(`  Found ${bounties.length} bounties`);

  console.log('Fetching existing GitHub issues...');
  const existingIssues = await getExistingIssues();
  console.log(`  Found ${existingIssues.length} existing owockibot issues`);

  console.log('Syncing bounties to GitHub Issues...');
  for (const bounty of bounties) {
    await syncBounty(bounty, existingIssues);
  }

  console.log('Sync complete.');
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
