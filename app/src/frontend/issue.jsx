// Issue view panel: "Get Unstuck".
//
// Shows the Ticket Starter for this issue (two starter ideas + who knows best). Choosing a
// teammate opens their profile card inline, with an opener written for this ticket.
// Built with UI Kit (@forge/react) so it looks native in the narrow Jira issue sidebar.
// Loading is two-step so the panel never sits on a spinner: 'cached' first (instant), then
// 'generate' if the AI text was not ready yet.

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Strong, Text, User, useProductContext,
} from '@forge/react';
import { invoke, router, rovo } from '@forge/bridge';

const AGENT = { type: 'forge', agentName: 'Ticket to Talk', agentKey: 'team-context-agent' };
const tzOffsetMin = new Date().getTimezoneOffset();
const HABIT_ICON = { clock: '🕑', chat: '💬', check: '✅' };

// Small grey section label.
const Label = ({ children }) => <Text size="small" color="color.text.subtlest"><Strong>{children}</Strong></Text>;

// Warm ivory-like panel for AI summaries, cool blue-grey for the opener (Atlassian tokens, dark-mode safe).
const Warm = ({ children }) => (
  <Box xcss={{ backgroundColor: 'color.background.accent.orange.subtlest', padding: 'space.150', borderRadius: 'border.radius.200' }}>{children}</Box>
);
const Cool = ({ children }) => (
  <Box xcss={{ backgroundColor: 'color.background.accent.blue.subtlest', padding: 'space.150', borderRadius: 'border.radius.200' }}>{children}</Box>
);

// The profile card for one helper, with the opener for this ticket.
const ProfileCard = ({ card, helper, issueKey, rovoOn, onClose }) => (
  <Box xcss={{ borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius.300', padding: 'space.200' }}>
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="start">
        <Stack space="space.050">
          <User accountId={card.id} />
          {card.dept ? <Lozenge appearance="new">{card.dept}</Lozenge> : null}
        </Stack>
        <Button appearance="subtle" spacing="compact" onClick={onClose}>Close</Button>
      </Inline>
      <Lozenge appearance="moved" isBold>✦ {card.title}</Lozenge>
      <Warm>
        <Stack space="space.050">
          <Label>✦ RECENTLY WORKING ON</Label>
          <Text>{card.busy}</Text>
        </Stack>
      </Warm>
      {helper.help ? (
        <Stack space="space.050">
          <Label>HOW THEY CAN HELP</Label>
          <Text>{helper.help}</Text>
        </Stack>
      ) : null}
      {card.habits.length ? (
        <Stack space="space.050">
          <Label>WORK PATTERNS · FROM JIRA</Label>
          {card.habits.map((h) => <Text key={h.text}>{HABIT_ICON[h.icon]} {h.text}{h.basis ? ` (${h.basis})` : ''}</Text>)}
        </Stack>
      ) : null}
      {rovoOn ? (
        <Button onClick={() => rovo.open({ ...AGENT, prompt: `What should I ask ${card.name} about ${issueKey}?` }).catch(() => {})}>
          ✨ Ask Rovo what to ask
        </Button>
      ) : null}
    </Stack>
  </Box>
);

const App = () => {
  const context = useProductContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [rovoOn, setRovoOn] = useState(false);

  const load = async (mode) => {
    const d = await invoke('getIssueStarter', { tzOffsetMin, mode });
    setData(d);
    return d;
  };

  useEffect(() => {
    load('cached')
      .then(async (d) => {
        if (d.pending) { setAiBusy(true); await load('generate'); }
      })
      .catch((e) => setError(String(e)))
      .finally(() => setAiBusy(false));
    rovo.isEnabled().then((on) => setRovoOn(!!on)).catch(() => {});
  }, []);

  const refresh = async () => {
    setAiBusy(true);
    try { await load('refresh'); } catch (e) { setError(String(e)); } finally { setAiBusy(false); }
  };

  // Open the full Ticket to Talk page in this project.
  // localId looks like "ari:cloud:ecosystem::extension/<appId>/<environmentId>/static/<moduleKey>".
  const openApp = () => {
    const ids = String(context?.localId || '').match(/extension\/([^/]+)\/([^/]+)\//);
    const project = context?.extension?.project;
    if (!ids || !project?.key) return;
    const type = { business: 'core', service_desk: 'servicedesk' }[project.type] || 'software';
    router.navigate(`/jira/${type}/projects/${project.key}/apps/${ids[1]}/${ids[2]}`);
  };

  if (error) return <SectionMessage appearance="error" title="Could not load"><Text>{error}</Text></SectionMessage>;
  if (!data) return <Spinner label="Loading Ticket Starter" />;

  const helper = data.helpers.find((h) => h.id === selected);
  const card = data.cards.find((c) => c.id === selected);

  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Heading size="small">Ticket Starter</Heading>
        <Text size="small" color="color.text.subtlest">
          {data.issue.key} · {aiBusy ? 'Writing AI suggestions…' : data.ai ? 'AI suggestions' : 'Plain suggestions'}
        </Text>
      </Stack>

      <Warm>
        <Stack space="space.100">
          <Label>✦ HOW TO START</Label>
          {data.ideas.slice(0, 2).map((idea, i) => <Text key={idea}>{i + 1}. {idea}</Text>)}
        </Stack>
      </Warm>

      <Stack space="space.100">
        <Label>ASK WHO KNOWS BEST</Label>
        <Inline space="space.075" shouldWrap>
          {data.cards.map((c) => (
            <Button key={c.id} appearance={c.id === selected ? 'primary' : 'default'} onClick={() => setSelected(c.id === selected ? null : c.id)}>
              {c.name.split(/[\s.+@]+/)[0]}
            </Button>
          ))}
        </Inline>
        {/* Match the first helper to its own card by id (card order can differ from helper order). */}
        {!selected && data.helpers[0] && data.cards.find((c) => c.id === data.helpers[0].id) ? (
          <Text size="small" color="color.text.subtle">{data.cards.find((c) => c.id === data.helpers[0].id).name}: {data.helpers[0].reason}</Text>
        ) : null}
      </Stack>

      {helper && card ? (
        <Stack space="space.100">
          <Text size="small" color="color.text.subtle">{helper.reason}</Text>
          <ProfileCard card={card} helper={helper} issueKey={data.issue.key} rovoOn={rovoOn} onClose={() => setSelected(null)} />
        </Stack>
      ) : null}

      <Inline space="space.100" shouldWrap>
        <Button appearance="primary" onClick={openApp}>Open Ticket to Talk →</Button>
        <Button appearance="subtle" isDisabled={aiBusy} onClick={refresh}>Refresh</Button>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
