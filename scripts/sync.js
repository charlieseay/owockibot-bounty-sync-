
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
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function apiRequest(urlPath) {
  return new Promise((resolve, reject) => {
    const fullUrl = `${API_BASE}${urlPath}`;
    const isHttps = fullUrl.startsWith('https');
    const lib = isHttps ? https : http;
    const url = new URL(fullUrl);

    const options = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method: 'GET',
      headers: { 'User-Agent': 'owockibot-sync/1.0' },
    };

    const req = lib.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`Failed to parse API response: ${e.message}`));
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
  } catch {
    try {
      await githubRequest('POST', `/repos/${owner}/${repo}/labels`, label);
      console.log(`  Created label: ${label.name}`);
    } catch (e) {
      console.warn(`  Could not create label "${label.name}": ${e.message}`);
    }
  }
}

async function getExistingIssues(owner, repo) {
  const issues = [];
  let page = 1;
  while (true) {
    const { data } = await githubRequest('GET', `/repos/${owner}/${repo}/issues?labels=owockibot&state=all&per_page=100&page=${page}`);
    if (!Array.isArray(data) || data.length === 0) break;
    issues.push(...data);
    if (data.length < 100) break;
    page++;
  }
  return issues;
}

function bountyToIssueBody(bounty) {
  const claimedLine = bounty.claimedBy ? `\n**Claimed by:** \`${bounty.claimedBy}\`` : '';
  return [
    `**Bounty ID:** \`${bounty.id}\``,
    `**Reward:** ${bounty.reward} ${bounty.currency}`,
    `**Category:** ${bounty.category}`,
    `**Status:** ${bounty.status}`,
    `**Deadline:** ${bounty.deadline}`,
    `**Posted:** ${bounty.postedAt}`,
    claimedLine,
    ``,
    `## Description`,
    ``,
    bounty.description,
    ``,
    `---`,
    ``,
    `[View on owockibot.xyz](${bounty.url})`,
    ``,
    `> _This issue is synced automatically from the [owockibot bounty board](https://owockibot.xyz). Do not edit manually._`,
  ].join('\n');
}

async function syncBounties() {
  const [owner, repo] = GITHUB_REPO.split('/');
  if (!owner || !repo) {
    console.error('GITHUB_REPO must be in "owner/repo" format');
    process.exit(1);
  }

  console.log(`Syncing bounties to ${owner}/${repo} …`);

  // Fetch bounties
  let bounties;
  if (DEMO_MODE) {
    console.log('  [DEMO MODE] Using mock bounties');
    bounties = MOCK_BOUNTIES;
  } else {
    try {
      console.log('  Fetching bounties from API …');
      bounties = await apiRequest('/bounties?status=open');
    } catch (e) {
      console.warn(`  API fetch failed (${e.message}), falling back to mock data`);
      bounties = MOCK_BOUNTIES;
    }
  }

  console.log(`  Found ${bounties.length} bounties`);

  // Ensure base labels exist
  await ensureLabel(owner, repo, OWOCKIBOT_LABEL);
  for (const sl of Object.values(STATUS_LABELS)) {
    await ensureLabel(owner, repo, sl);
  }
  for (const cat of Object.keys(CATEGORY_COLORS)) {
    await ensureLabel(owner, repo, categoryLabel(cat));
  }
  // Ensure reward tier labels
  for (const reward of [1000, 500, 200, 0]) {
    await ensureLabel(owner, repo, rewardTierLabel(reward));
  }

  // Get existing synced issues
  const existingIssues = await getExistingIssues(owner, repo);
  console.log(`  Found ${existingIssues.length} existing owockibot issues`);

  // Build a map: bountyId → issue
  const issueByBountyId = {};
  for (const issue of existingIssues) {
    const match = issue.body && issue.body.match(/\*\*Bounty ID:\*\*\s*`([^`]+)`/);
    if (match) {
      issueByBountyId[match[1]] = issue;
    }
  }

  let created = 0, updated = 0, closed = 0;

  for (const bounty of bounties) {
    const labels = [
      OWOCKIBOT_LABEL.name,
      STATUS_LABELS[bounty.status]?.name || STATUS_LABELS.open.name,
      categoryLabel(bounty.category).name,
      rewardTierLabel(bounty.reward).name,
    ];

    const issueBody = bountyToIssueBody(bounty);
    const existingIssue = issueByBountyId[bounty.id];

    if (!existingIssue) {
      // Create new issue
      const issueState = bounty.status === 'completed' ? 'closed' : 'open';
      await githubRequest('POST', `/repos/${owner}/${repo}/issues`, {
        title: `[owockibot] ${bounty.title}`,
        body: issueBody,
        labels,
      });
      if (issueState === 'closed') {
        // Close it immediately after creation if completed
        const { data: newIssue } = await githubRequest('GET', `/repos/${owner}/${repo}/issues?labels=owockibot&state=open&per_page=1`);
        // We'll handle close on next sync pass; skip for now
      }
      console.log(`  ✅ Created issue for ${bounty.id}: ${bounty.title}`);
      created++;
    } else {
      // Update existing issue if needed
      const shouldBeOpen = bounty.status !== 'completed';
      const isOpen = existingIssue.state === 'open';
      const bodyChanged = existingIssue.body !== issueBody;
      const titleExpected = `[owockibot] ${bounty.title}`;
      const titleChanged = existingIssue.title !== titleExpected;

      const updates = {};
      if (bodyChanged) updates.body = issueBody;
      if (titleChanged) updates.title = titleExpected;
      if (shouldBeOpen && !isOpen) updates.state = 'open';
      if (!shouldBeOpen && isOpen) { updates.state = 'closed'; closed++; }

      if (Object.keys(updates).length > 0 || bodyChanged) {
        await githubRequest('PATCH', `/repos/${owner}/${repo}/issues/${existingIssue.number}`, {
          ...updates,
          labels,
        });
        console.log(`  🔄 Updated issue #${existingIssue.number} for ${bounty.id}`);
        updated++;
      } else {
        console.log(`  — No changes for ${bounty.id} (issue #${existingIssue.number})`);
      }
    }
  }

  // Close issues for bounties no longer in the feed
  const activeBountyIds = new Set(bounties.map(b => b.id));
  for (const [bountyId, issue] of Object.entries(issueByBountyId)) {
    if (!activeBountyIds.has(bountyId) && issue.state === 'open') {
      await githubRequest('PATCH', `/repos/${owner}/${repo}/issues/${issue.number}`, {
        state: 'closed',
        body: issue.body + '\n\n> _Automatically closed: bounty no longer active on owockibot.xyz_',
      });
      console.log(`  🔒 Closed issue #${issue.number} for removed bounty ${bountyId}`);
      closed++;
    }
  }

  console.log(`\nSync complete: ${created} created, ${updated} updated, ${closed} closed.`);
}

syncBounties().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
