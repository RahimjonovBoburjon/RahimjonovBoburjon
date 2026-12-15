// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const dir = new URL('./', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', dir), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN set, so nothing was fetched. The cards will use sample data.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.errors) throw new Error(`GitHub API error ${res.status}: ${JSON.stringify(json.errors ?? json.message)}`);
  return json.data;
}

const USER = `query($login: String!) {
  user(login: $login) {
    login name createdAt
    followers { totalCount }
    allRepos: repositories(ownerAffiliations: OWNER, privacy: PUBLIC) { totalCount }
    contributionsCollection {
      totalCommitContributions totalPullRequestContributions totalIssueContributions restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date weekday contributionCount contributionLevel } }
      }
    }
  }
}`;

const REPOS = `query($login: String!, $after: String) {
  user(login: $login) {
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name stargazerCount
        primaryLanguage { name }
        languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
      }
    }
  }
}`;

const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

const { user } = await gql(USER, { login: cfg.username });
if (!user) throw new Error(`GitHub user "${cfg.username}" was not found.`);

const repos = [];
for (let after = null; ; ) {
  const page = (await gql(REPOS, { login: cfg.username, after })).user.repositories;
  repos.push(...page.nodes);
  if (!page.pageInfo.hasNextPage) break;
  after = page.pageInfo.endCursor;
}

const languages = {};
for (const r of repos) for (const e of r.languages.edges) languages[e.node.name] = (languages[e.node.name] ?? 0) + e.size;

const cc = user.contributionsCollection;
const data = {
  fetchedAt: new Date().toISOString(),
  login: user.login,
  commits: cc.totalCommitContributions,
  prs: cc.totalPullRequestContributions,
  issues: cc.totalIssueContributions,
  privateContributions: cc.restrictedContributionsCount,
  stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
  repos: user.allRepos.totalCount,
  followers: user.followers.totalCount,
  languages: Object.entries(languages).map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
  repoMeta: Object.fromEntries(repos.map((r) => [r.name, { stars: r.stargazerCount, language: r.primaryLanguage?.name ?? null }])),
  calendar: {
    total: cc.contributionCalendar.totalContributions,
    weeks: cc.contributionCalendar.weeks.map((w) =>
      w.contributionDays.map((d) => ({ date: d.date, weekday: d.weekday, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0 })),
    ),
  },
};

await mkdir(new URL('data/', dir), { recursive: true });
await writeFile(new URL('data/github.json', dir), JSON.stringify(data, null, 2));
console.log(
  `Saved data for ${data.login}: ${data.calendar.total} contributions in the last year, ${data.commits} commits, ` +
    `${data.stars} stars, ${data.repos} public repos, ${data.languages.length} languages.`,
);
