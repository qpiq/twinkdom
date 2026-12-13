/** Typed gameplay events emitted by the sim for render/ui/audio/vfx consumers. */
import type { Phase } from '../core/phases';
import type { ArchetypeId, ItemId } from './catalog';
import type { MilestoneId, NightReport, RentReport } from './state';

export type ServeActor = 'player' | 'staff';
export type FailReason = 'wrong_order' | 'out_of_stock' | 'staff_mistake' | 'patience' | 'no_karaoke' | 'not_stocked';

export interface GameEvents {
  phaseChanged: { from: Phase; to: Phase; day: number };
  barPurchased: { barId: string; name: string; price: number };
  barRenamed: { barId: string; name: string };
  restocked: { barId: string; itemId: ItemId; qty: number; cost: number };
  staffHired: { staffId: string; fee: number };
  staffFired: { staffId: string };
  staffAssigned: { staffId: string; barId: string | null };
  playerBarChanged: { barId: string };
  karaokeInstalled: { barId: string; cost: number };
  customerArrived: { barId: string; customerId: string; archetypeId: ArchetypeId };
  customerTurnedAway: { barId: string; archetypeId: ArchetypeId };
  customerServed: {
    barId: string; customerId: string; by: ServeActor; staffId: string | null;
    revenue: number; tip: number; combo: number; fever: boolean;
  };
  customerFailed: { barId: string; customerId: string; by: ServeActor | 'none'; staffId: string | null; reason: FailReason };
  comboBroken: { previous: number };
  feverStarted: { durationSec: number };
  feverEnded: Record<string, never>;
  nightEnded: { report: NightReport };
  rentPaid: { report: RentReport };
  milestone: { id: MilestoneId; title: string; text: string };
  gameOver: { day: number; cash: number };
  victory: { day: number; cash: number };
}
