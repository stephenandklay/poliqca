/**
 * 组态路径 → COBE 地球反投辅助函数。
 */

import { pathMembership, type QcaCase, type Solution, type SolutionPath } from '../engine';
import type { CountryRecord, VariableDef } from './dataset';

/** H1 深松绿 / H2 静谧藏青 / H3 陶土琥珀 */
export const PATH_COLORS = ['#1B6B56', '#2B5B84', '#C47335'] as const;

export function pathColor(index: number): string {
  return PATH_COLORS[index % PATH_COLORS.length];
}

export interface ProjectedCase {
  countryId: string;
  membership: number;
  color: string;
  pathIndex: number;
}

export interface FocusTarget {
  lng: number;
  lat: number;
  key: string;
}

export type PathSelection = number | 'all';

/** 某条路径覆盖案例及其路径隶属度（> 0.5），按隶属度从高到低排序 */
export function coveredCaseMemberships(
  path: SolutionPath,
  cases: QcaCase[],
  conditions: string[],
): Array<{ caseId: string; membership: number }> {
  return cases
    .map((c) => ({
      caseId: c.id,
      membership: pathMembership(path.implicant, c, conditions),
    }))
    .filter((item) => item.membership > 0.5)
    .sort((a, b) => b.membership - a.membership);
}

/**
 * 将选中的路径（单条或全部同屏）投影为地球高亮案例。
 * 当同一国家被多条路径覆盖时，取路径隶属度最高者决定其语义色。
 */
export function buildProjectedCases(
  solution: Solution,
  selection: number | 'all',
  cases: QcaCase[],
  conditions: string[],
): ProjectedCase[] {
  const indices =
    selection === 'all' ? solution.paths.map((_, index) => index) : [selection];
  const best = new Map<string, ProjectedCase>();

  for (const pathIndex of indices) {
    const path = solution.paths[pathIndex];
    if (!path) continue;
    const color = pathColor(pathIndex);
    for (const c of cases) {
      const membership = pathMembership(path.implicant, c, conditions);
      if (membership <= 0.5) continue;
      const prev = best.get(c.id);
      if (!prev || membership > prev.membership) {
        best.set(c.id, { countryId: c.id, membership, color, pathIndex });
      }
    }
  }

  return [...best.values()].sort((a, b) => b.membership - a.membership);
}

/** 依据路径中的核心条件组合，为路径推断一个可读的机制型标题 */
export function inferPathTitle(path: SolutionPath, index: number): string {
  const has = (condition: string, present: boolean) =>
    path.literals.some((literal) => literal.condition === condition && literal.present === present);
  if (has('rd_gdp', true) && has('carbon_policy_score', true)) return '研发与政策双驱动型';
  if (
    has('carbon_policy_score', true) &&
    (has('gov_effectiveness', true) ||
      has('reg_quality', true) ||
      has('manufacturing_gdp', true))
  ) {
    return '制度与政策协同型';
  }
  if (
    has('carbon_policy_score', true) &&
    (has('gov_effectiveness', false) || has('reg_quality', false))
  ) {
    return '政策引领追赶型';
  }
  if (has('rd_gdp', true)) return '研发创新驱动型';
  if (has('carbon_policy_score', false)) return '弱政策约束型';
  return `多元组态路径 ${index + 1}`;
}

function conditionLabel(variableById: Map<string, VariableDef>, id: string): string {
  const def = variableById.get(id);
  return def ? `${def.code} ${def.nameZh}` : id;
}

function describeLiteral(
  variableById: Map<string, VariableDef>,
  literal: SolutionPath['literals'][number],
): string {
  return `${conditionLabel(variableById, literal.condition)}${literal.present ? '存在' : '缺失'}`;
}

/** 将路径文字条件拆分为独立的中文条件片段，供机制解读卡整词换行展示 */
export function formatPathConditionParts(
  variableById: Map<string, VariableDef>,
  path: SolutionPath,
): string[] {
  const literals = path.literals.filter((literal) => literal.present !== null);
  if (literals.length === 0) return ['无条件限制'];
  return literals.map(
    (literal) =>
      `${conditionLabel(variableById, literal.condition)}（${literal.present ? '存在' : '缺失'}）`,
  );
}

/** 将路径文字条件渲染为中文条件组合，供机制解读卡优先展示（取代长英文表达式） */
export function formatPathConditionCombination(
  variableById: Map<string, VariableDef>,
  path: SolutionPath,
): string {
  return formatPathConditionParts(variableById, path).join(' × ');
}

export interface MechanismNarrativeParams {
  solution: Solution;
  selection: PathSelection;
  cases: QcaCase[];
  conditions: string[];
  variableById: Map<string, VariableDef>;
  countryNames?: Record<string, { nameZh: string; iso3: string }>;
  outcomeName?: string;
}

/**
 * 纯本地规则引擎：基于当前选中路径（或全部路径）的核心/边缘条件、
 * 覆盖度指标与典型国家，即时生成严谨的学术机制摘要（不编造任何未计算数值）。
 */
export function buildPathMechanismSummary(params: MechanismNarrativeParams): string {
  const { solution, selection, cases, conditions, variableById, countryNames, outcomeName } = params;
  const paths = solution.paths;
  if (paths.length === 0) {
    return '当前参数下未求解出正向组态路径，暂无法生成机制摘要。';
  }

  const outcomeText = outcomeName ? `高${outcomeName}` : '高结果水平';
  const labelOf = (countryId: string) => {
    const info = countryNames?.[countryId];
    return info ? `${info.nameZh}（${info.iso3}）` : countryId;
  };

  const describeCaseList = (path: SolutionPath, limit = 3): string => {
    const memberships = coveredCaseMemberships(path, cases, conditions);
    if (memberships.length === 0) return '暂无隶属度 > 0.5 的典型案例';
    const top = memberships
      .slice(0, limit)
      .map((item) => `${labelOf(item.caseId)}，μ=${item.membership.toFixed(3)}`)
      .join('、');
    return `覆盖 ${memberships.length} 个典型案例，其中路径隶属度居前的包括${top}`;
  };

  const singlePathNarrative = (path: SolutionPath, index: number): string => {
    const corePresent = path.literals.filter((l) => l.role === 'core_present');
    const coreAbsent = path.literals.filter((l) => l.role === 'core_absent');
    const periphPresent = path.literals.filter((l) => l.role === 'peripheral_present');
    const periphAbsent = path.literals.filter((l) => l.role === 'peripheral_absent');
    const sentences: string[] = [];

    sentences.push(
      `H${index + 1}「${inferPathTitle(path, index)}」对应组态条件组合：${formatPathConditionCombination(variableById, path)}。`,
    );

    if (corePresent.length > 0 || coreAbsent.length > 0) {
      const clauses: string[] = [];
      if (corePresent.length > 0) {
        clauses.push(
          `以 ${corePresent
            .map((l) => describeLiteral(variableById, l))
            .join('、')}为核心存在条件`,
        );
      }
      if (coreAbsent.length > 0) {
        clauses.push(
          `以 ${coreAbsent
            .map((l) => describeLiteral(variableById, l))
            .join('、')}为核心缺失条件`,
        );
      }
      sentences.push(
        `该路径${clauses.join('，并')}，在组态层面提示上述核心条件的特定组合与${outcomeText}相联系。`,
      );
    } else {
      sentences.push(
        `该路径未包含核心条件，主要由边缘条件的情境组合刻画，提示其解释力更依赖具体案例情境。`,
      );
    }

    if (periphPresent.length > 0 || periphAbsent.length > 0) {
      const roleText: string[] = [];
      if (periphPresent.length > 0) {
        roleText.push(
          `${periphPresent
            .map((l) => describeLiteral(variableById, l))
            .join('、')}作为边缘存在条件`,
        );
      }
      if (periphAbsent.length > 0) {
        roleText.push(
          `${periphAbsent
            .map((l) => conditionLabel(variableById, l.condition))
            .join('、')}的边缘缺失`,
        );
      }
      sentences.push(
        `${roleText.join('，以及')}发挥辅助与情境调节作用，说明该路径并非依赖单一条件，而是多重条件的等效组合。`,
      );
    }

    sentences.push(
      `统计表现上，该路径原始一致性为 ${path.consistency.toFixed(3)}、PRI 为 ${path.priConsistency.toFixed(3)}，原始覆盖度为 ${path.rawCoverage.toFixed(3)}、唯一覆盖度为 ${path.uniqueCoverage.toFixed(3)}；${describeCaseList(path)}。`,
    );
    return sentences.join('');
  };

  if (selection !== 'all' && paths[selection]) {
    return singlePathNarrative(paths[selection], selection);
  }

  if (paths.length === 1) {
    return (
      singlePathNarrative(paths[0], 0) +
      ` 总体解一致性为 ${solution.solutionConsistency.toFixed(3)}、总体覆盖度为 ${solution.solutionCoverage.toFixed(3)}、解 PRI 为 ${solution.solutionPRI.toFixed(3)}。`
    );
  }

  const perPath = paths
    .map((path, index) => {
      const core = path.literals
        .filter(
          (l) =>
            (l.role === 'core_present' || l.role === 'core_absent') && l.present !== null,
        )
        .map(
          (l) =>
            `${conditionLabel(variableById, l.condition)}（${l.present ? '存在' : '缺失'}）`,
        )
        .join(' × ');
      const covered = coveredCaseMemberships(path, cases, conditions).length;
      return `H${index + 1}「${inferPathTitle(path, index)}」${core ? `以 ${core}为核心条件` : '由边缘条件组合驱动'}（一致性 ${path.consistency.toFixed(3)}、原始覆盖度 ${path.rawCoverage.toFixed(3)}、覆盖 ${covered} 个典型案例）`;
    })
    .join('；');

  const allMemberships = new Set<string>();
  for (const path of paths) {
    for (const item of coveredCaseMemberships(path, cases, conditions)) {
      allMemberships.add(item.caseId);
    }
  }

  return `总体解共识别 ${paths.length} 条等效组态路径，解一致性为 ${solution.solutionConsistency.toFixed(3)}、解覆盖度为 ${solution.solutionCoverage.toFixed(3)}、解 PRI 为 ${solution.solutionPRI.toFixed(3)}，共覆盖 ${allMemberships.size} 个典型案例。分路径看：${perPath}。多条路径共同指向${outcomeText}的组态等效性——不同条件组合可在各自情境下与结果相联系，具体机制阐释需结合典型案例的政策文本与制度背景进一步核验。`;
}

/** 计算路径案例的地理质心（球面平均，避免跨日期变更线跳变） */
export function computeFocusTarget(
  countryIds: string[],
  countries: CountryRecord[],
  key: string,
): FocusTarget | null {
  const byId = new Map(countries.map((c) => [c.id, c]));
  let x = 0;
  let y = 0;
  let z = 0;
  let count = 0;
  for (const id of countryIds) {
    const coords = byId.get(id)?.coords;
    if (!coords) continue;
    const lng = (coords[0] * Math.PI) / 180;
    const lat = (coords[1] * Math.PI) / 180;
    x += Math.cos(lat) * Math.cos(lng);
    y += Math.cos(lat) * Math.sin(lng);
    z += Math.sin(lat);
    count += 1;
  }
  if (count === 0) return null;
  const meanLng = Math.atan2(y, x);
  const meanLat = Math.atan2(z, Math.sqrt(x * x + y * y));
  return {
    lng: (meanLng * 180) / Math.PI,
    lat: (meanLat * 180) / Math.PI,
    key,
  };
}
