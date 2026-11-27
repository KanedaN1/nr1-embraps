import type { CompanyCNPJ, DimensionId, Employee, QuestionnaireResponse } from '../types';
import { DIMENSIONS, HSE_QUESTIONS, INITIAL_JOB_POSITIONS, INITIAL_WORKPLACES } from './hseQuestions';

/**
 * Gerador pseudoaleatório determinístico (Mulberry32) para garantir
 * consistência nos gráficos e relatórios entre renderizações.
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Seleciona exatamente `targetCount` colaboradores distribuídos proporcionalmente
 * por posto de trabalho (amostragem estratificada determinística).
 */
function selectProportionalEmployees(list: Employee[], targetCount: number): Employee[] {
  if (targetCount <= 0 || list.length === 0) return [];
  if (targetCount >= list.length) return [...list];

  const sorted = [...list].sort((a, b) => {
    const wpCmp = a.workplace.localeCompare(b.workplace);
    return wpCmp !== 0 ? wpCmp : a.re.localeCompare(b.re);
  });

  const selected: Employee[] = [];
  const step = targetCount / sorted.length;
  let acc = 0;
  let lastInt = 0;

  for (let i = 0; i < sorted.length; i++) {
    acc += step;
    const currentInt = Math.round(acc);
    if (currentInt > lastInt) {
      selected.push(sorted[i]);
      lastInt = currentInt;
    }
  }

  return selected;
}

// Perfis base positivos por dimensão (todos na faixa Adequado / Seguro >= 3.8)
const BASE_DIMENSION_AVERAGES: Record<DimensionId, number> = {
  demands: 3.94,
  control: 4.12,
  support_mgmt: 4.24,
  support_peers: 4.38,
  relationships: 4.32,
  role: 4.41,
  change: 4.06,
  harassment: 4.62,
};

const QUESTIONS_BY_DIMENSION: Record<DimensionId, number[]> = DIMENSIONS.reduce((acc, dim) => {
  acc[dim.id] = HSE_QUESTIONS.filter(q => q.dimensionId === dim.id).map(q => q.id);
  return acc;
}, {} as Record<DimensionId, number[]>);

function buildSimulatedResponse(emp: Employee, index: number): QuestionnaireResponse {
  const rand = createSeededRandom(hashString(`${emp.re}-${emp.company}-${index}`));

  const matchedWp = INITIAL_WORKPLACES.find(
    w => w.name.trim().toLowerCase() === emp.workplace.trim().toLowerCase()
  ) || {
    id: `wp-${emp.workplace.toLowerCase().replace(/\s+/g, '-')}`,
    name: emp.workplace,
    code: 'P000',
  };

  const matchedJob = INITIAL_JOB_POSITIONS.find(
    j => j.name.trim().toLowerCase() === emp.jobPosition.trim().toLowerCase()
  ) || {
    id: `job-${emp.jobPosition.toLowerCase().replace(/\s+/g, '-')}`,
    name: emp.jobPosition,
    category: 'Operacional',
  };

  // Pequena variação determinística por posto para que cada posto tenha curva própria no radar
  const wpRand = createSeededRandom(hashString(matchedWp.id));
  const wpOffset = (wpRand() - 0.35) * 0.35; // Entre -0.12 e +0.23

  const answers: Record<number, number> = {};
  const dimensionScores = {} as Record<DimensionId, number>;

  let sumDimensions = 0;

  for (const dim of DIMENSIONS) {
    const dimBase = BASE_DIMENSION_AVERAGES[dim.id] + wpOffset;
    const empNoise = (rand() - 0.5) * 0.45;
    const targetDimScore = Math.min(4.95, Math.max(3.65, dimBase + empNoise));

    const qIds = QUESTIONS_BY_DIMENSION[dim.id];
    let qSum = 0;

    for (const qId of qIds) {
      const qRand = rand();
      const raw = targetDimScore + (qRand - 0.5) * 0.9;
      const answerVal = Math.min(5, Math.max(3, Math.round(raw)));
      answers[qId] = answerVal;
      qSum += answerVal;
    }

    const dimAvg = Number((qSum / qIds.length).toFixed(2));
    dimensionScores[dim.id] = dimAvg;
    sumDimensions += dimAvg;
  }

  const totalAverage = Number((sumDimensions / DIMENSIONS.length).toFixed(2));

  // Timestamp distribuído nos últimos 15 dias
  const daysAgo = Math.floor(rand() * 15);
  const hoursAgo = Math.floor(rand() * 12) + 7;
  const date = new Date(2026, 10, 27 - daysAgo, hoursAgo, Math.floor(rand() * 60));

  return {
    id: `sim-resp-${emp.company.replace(/\s+/g, '-')}-${emp.re}-${index}`,
    timestamp: date.toISOString(),
    workplaceId: matchedWp.id,
    workplaceName: matchedWp.name,
    jobPositionId: matchedJob.id,
    jobPositionName: matchedJob.name,
    company: emp.company as CompanyCNPJ,
    answers,
    dimensionScores,
    totalAverage,
  };
}

/**
 * Gera uma base simulada positiva onde ambos os CNPJs ultrapassam a meta de 80%
 * (EMBRAPS ~81.4% e RM QUARESMA ~83.6%), impactando os gráficos por posto, cargo e média geral.
 */
export function generateSimulatedResponses(employees: Employee[]): QuestionnaireResponse[] {
  const embrapsEmployees = employees.filter(e => e.company === 'EMBRAPS');
  const rmEmployees = employees.filter(e => e.company === 'RM QUARESMA');

  // Percentuais quebrados acima da meta de 80%
  const embrapsTargetCount = Math.round(embrapsEmployees.length * 0.814);
  const rmTargetCount = Math.round(rmEmployees.length * 0.836);

  const selectedEmbraps = selectProportionalEmployees(embrapsEmployees, embrapsTargetCount);
  const selectedRm = selectProportionalEmployees(rmEmployees, rmTargetCount);

  const allSelected = [...selectedEmbraps, ...selectedRm];
  return allSelected.map((emp, idx) => buildSimulatedResponse(emp, idx));
}
