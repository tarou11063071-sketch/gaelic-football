import { SCORING } from '../config.js';

// 得点管理。描画や物理には依存しない。
export class ScoreBoard {
  constructor(teamIds) {
    this.scores = new Map(teamIds.map((id) => [id, { goals: 0, points: 0 }]));
  }

  addGoal(teamId) {
    this.#get(teamId).goals += 1;
  }

  // value: SCORING.point (通常) または SCORING.twoPointer
  addPoint(teamId, value = SCORING.point) {
    this.#get(teamId).points += value;
  }

  total(teamId) {
    const { goals, points } = this.#get(teamId);
    return goals * SCORING.goal + points;
  }

  // ゲーリックフットボールの "G-PP" 形式 (例: 2ゴール 7ポイント → "2-07")
  format(teamId) {
    const { goals, points } = this.#get(teamId);
    return `${goals}-${String(points).padStart(2, '0')}`;
  }

  reset() {
    for (const score of this.scores.values()) {
      score.goals = 0;
      score.points = 0;
    }
  }

  #get(teamId) {
    const score = this.scores.get(teamId);
    if (!score) throw new Error(`Unknown team: ${teamId}`);
    return score;
  }
}
