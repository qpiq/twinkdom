import { DISTRICT_SLOTS } from './district';
import type { MilestoneId, SimContext } from './state';

export const MILESTONE_TEXT: Readonly<Record<MilestoneId, { title: string; text: string }>> = {
  opening: {
    title: 'Day 1 — Doors Open!',
    text: 'New city, new language, one tiny bar with five stools. Tonight, Ni-chōme gets a little brighter.',
  },
  first_hire: {
    title: 'First Staff Hire',
    text: 'You are not doing this alone anymore. A friendly face behind the counter makes it feel like home.',
  },
  first_expansion: {
    title: 'First Expansion',
    text: 'A second sign glows in the alley. Regulars are starting to say your name like a local legend.',
  },
  half_town: {
    title: 'Half the Town!',
    text: 'Half the district flies your colors. The welcome you once hoped for, you now give to everyone.',
  },
  district_legend: {
    title: 'District Legend',
    text: 'Every lot is yours. Survive one more week of rent and the whole gay town is your kingdom.',
  },
};

export function awardMilestone(ctx: SimContext, id: MilestoneId): void {
  if (ctx.state.milestones.includes(id)) return;
  ctx.state.milestones.push(id);
  ctx.bus.emit('milestone', { id, ...MILESTONE_TEXT[id] });
}

/** Check ownership-based milestones after a purchase. */
export function checkOwnershipMilestones(ctx: SimContext): void {
  const owned = ctx.state.barOrder.length;
  const total = DISTRICT_SLOTS.length;
  if (owned >= 2) awardMilestone(ctx, 'first_expansion');
  if (owned >= Math.ceil(total / 2)) awardMilestone(ctx, 'half_town');
  if (owned >= total) awardMilestone(ctx, 'district_legend');
}
