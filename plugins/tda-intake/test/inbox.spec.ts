import { describe, expect, it } from 'vitest';
import { assertReplayEquivalence, compareReplay } from '@tda/testkit';
import { setup } from './helpers.ts';

describe('多需求收件箱', () => {
  it('按会话、消息和分段去重，串行激活，排队时不允许抽取，提交后新委托独立', async () => {
    const rig = await setup();
    try {
      const api = rig.service;
      const source = { sessionId: 's1', messageId: 'm1', segment: 0 };
      const [a, again, b, c] = await Promise.all([
        api.enqueue(source, '适配 DSH'),
        api.enqueue(source, '适配 DSH'),
        api.enqueue({ ...source, segment: 1 }, '优化全景'),
        api.enqueue({ ...source, sessionId: 's2' }, '适配 DSH'),
      ]);
      expect(again.id).toBe(a.id);
      expect(rig.timeline.chunks).toHaveLength(3);
      expect(api.inbox().map(d => d.id)).toEqual([a.id, b.id, c.id]);
      await expect(api.extract(b.id)).rejects.toMatchObject({ code: 'DRAFT_NOT_DRAFTING' });
      const first = await Promise.all([api.activateNext(), api.activateNext()]);
      expect(first.map(d => d?.id)).toEqual([a.id, undefined]);
      await api.extract(a.id);
      const proposal = await api.propose(a.id);
      const { approvalId } = await api.confirmRequest('human', proposal.id);
      await api.commit(proposal.id, rig.supervision.approve(approvalId, 'tok-' + approvalId.replace('appr-', '')));
      expect((await api.activateNext())?.id).toBe(b.id);
      expect(api.draft(a.id)?.status).toBe('committed');
      expect((await api.enqueue(source, '适配 DSH')).id).toBe(a.id);
      expect(api.inbox().map(d => d.id)).toEqual([c.id]);
      expect(JSON.stringify(rig.published)).not.toContain('优化全景');
      expect(rig.reconciler.reconcile().ok).toBe(true);
      assertReplayEquivalence(compareReplay(rig.published, rig.domain.table('intake_drafts').entries(),
        event => 'rawEntryId' in event.payload ? { key: event.businessId, value: event.payload } : undefined));
    } finally {
      await rig.dispose();
    }
  });
});
