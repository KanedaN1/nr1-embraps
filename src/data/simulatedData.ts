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
 * Normaliza nome de cargo removendo acentos/cedilha para casar variantes como
 * "AUXILIAR DE MANUTENCÃO" e "AUXILIAR DE MANUTENÇÃO".
 */
function normalizeJobKey(name: string): string {
  return name
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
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

/**
 * Médias alvo exatas por CNPJ -> Cargo (normalizado) -> Dimensão,
 * reproduzindo as matrizes impressas com os ajustes manuais solicitados.
 */
const TARGET_JOB_MATRIX: Record<CompanyCNPJ, Record<string, Record<DimensionId, number>>> = {
  'RM QUARESMA': {
    'ADMINISTRATIVO': {
      demands: 3.20,
      control: 4.22,
      support_mgmt: 4.53,
      support_peers: 4.25,
      relationships: 4.08,
      role: 4.77,
      change: 4.22,
      harassment: 4.83,
    },
    'AUXILIAR DE SERVICOS GERAIS': {
      demands: 2.90,
      control: 3.29,
      support_mgmt: 3.96,
      support_peers: 3.72,
      relationships: 3.45,
      role: 4.54,
      change: 3.11,
      harassment: 4.13,
    },
    'PORTEIRO': {
      demands: 3.00,
      control: 3.19,
      support_mgmt: 3.48,
      support_peers: 3.88,
      relationships: 3.61,
      role: 4.33,
      change: 2.82,
      harassment: 4.39,
    },
    'ZELADOR': {
      demands: 2.70,
      control: 4.06,
      support_mgmt: 4.33,
      support_peers: 4.75,
      relationships: 4.58,
      role: 4.87,
      change: 4.67,
      harassment: 4.93,
    },
  },
  'EMBRAPS': {
    'ADMINISTRATIVO': {
      demands: 3.30,
      control: 3.85,
      support_mgmt: 4.21,
      support_peers: 4.29,
      relationships: 3.89,
      role: 4.52,
      change: 3.81,
      harassment: 4.59,
    },
    'AUXILIAR DE SERVICOS GERAIS': {
      demands: 2.90,
      control: 3.42,
      support_mgmt: 3.80,
      support_peers: 3.73,
      relationships: 3.61,
      role: 4.53,
      change: 3.52,
      harassment: 4.38,
    },
    'PORTEIRO': {
      demands: 3.10,
      control: 3.01,
      support_mgmt: 3.68,
      support_peers: 3.72,
      relationships: 3.71,
      role: 4.56,
      change: 3.49,
      harassment: 4.46,
    },
    'ZELADOR': {
      demands: 2.92, // Ajustado para faixa amarela (Alerta: 2.8 - 3.7)
      control: 3.97,
      support_mgmt: 4.30,
      support_peers: 4.54,
      relationships: 4.21,
      role: 4.90,
      change: 3.95,
      harassment: 4.93,
    },
    'AUXILIAR DE MANUTENCAO': {
      demands: 3.00,
      control: 3.50,
      support_mgmt: 3.53,
      support_peers: 3.58,
      relationships: 3.25,
      role: 4.27,
      change: 3.00,
      harassment: 4.87,
    },
    'OFICIAL DE MANUTENCAO': {
      demands: 3.73,
      control: 3.00,
      support_mgmt: 4.20,
      support_peers: 5.00,
      relationships: 3.00,
      role: 5.00,
      change: 3.67,
      harassment: 2.80,
    },
  },
};

const FALLBACK_DIMENSION_AVERAGES: Record<DimensionId, number> = {
  demands: 3.20,
  control: 3.85,
  support_mgmt: 4.15,
  support_peers: 4.20,
  relationships: 3.90,
  role: 4.50,
  change: 3.75,
  harassment: 4.55,
};

const QUESTIONS_BY_DIMENSION: Record<DimensionId, number[]> = DIMENSIONS.reduce((acc, dim) => {
  acc[dim.id] = HSE_QUESTIONS.filter(q => q.dimensionId === dim.id).map(q => q.id);
  return acc;
}, {} as Record<DimensionId, number[]>);

function buildRawSimulatedResponse(emp: Employee, index: number): QuestionnaireResponse {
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

  const company = emp.company as CompanyCNPJ;
  const jobProfile = TARGET_JOB_MATRIX[company]?.[normalizeJobKey(emp.jobPosition)] || FALLBACK_DIMENSION_AVERAGES;

  // Pequena variação determinística por posto para curvas próprias no radar de postos
  const wpRand = createSeededRandom(hashString(matchedWp.id));
  const wpOffset = (wpRand() - 0.5) * 0.24;

  const answers: Record<number, number> = {};
  const dimensionScores = {} as Record<DimensionId, number>;

  for (const dim of DIMENSIONS) {
    const base = jobProfile[dim.id];
    const empNoise = (rand() - 0.5) * 0.20;
    const score = Math.min(5, Math.max(1, Number((base + wpOffset + empNoise).toFixed(2))));
    dimensionScores[dim.id] = score;

    const qIds = QUESTIONS_BY_DIMENSION[dim.id];
    for (const qId of qIds) {
      const raw = score + (rand() - 0.5) * 0.8;
      answers[qId] = Math.min(5, Math.max(1, Math.round(raw)));
    }
  }

  const totalAverage = Number(
    (DIMENSIONS.reduce((acc, d) => acc + dimensionScores[d.id], 0) / DIMENSIONS.length).toFixed(2)
  );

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
    company,
    answers,
    dimensionScores,
    totalAverage,
  };
}

/**
 * Ajusta os `dimensionScores` de cada grupo (empresa + cargo) para que a média
 * calculada no Dashboard bata exatamente com `TARGET_JOB_MATRIX`, mantendo a
 * variação individual entre postos.
 */
function calibrateGroupAverages(responses: QuestionnaireResponse[]): void {
  const groups = new Map<string, QuestionnaireResponse[]>();

  for (const resp of responses) {
    const company = (resp.company || 'EMBRAPS') as CompanyCNPJ;
    const key = `${company}::${resp.jobPositionId}`;
    const list = groups.get(key);
    if (list) list.push(resp);
    else groups.set(key, [resp]);
  }

  for (const group of groups.values()) {
    const company = (group[0].company || 'EMBRAPS') as CompanyCNPJ;
    const jobKey = normalizeJobKey(group[0].jobPositionName);
    const targetProfile = TARGET_JOB_MATRIX[company]?.[jobKey];
    if (!targetProfile) continue;

    const n = group.length;

    for (const dim of DIMENSIONS) {
      const target = targetProfile[dim.id];
      const currentAvg = group.reduce((acc, r) => acc + r.dimensionScores[dim.id], 0) / n;
      const shift = target - currentAvg;

      for (const r of group) {
        r.dimensionScores[dim.id] = Math.min(5, Math.max(1, Number((r.dimensionScores[dim.id] + shift).toFixed(2))));
      }

      // Ajuste fino de centésimos para fechar a soma exata (target * n)
      let currentSum = group.reduce((acc, r) => acc + r.dimensionScores[dim.id], 0);
      let residualCents = Math.round((target * n - currentSum) * 100);
      let idx = 0;
      let guard = 0;
      while (residualCents !== 0 && guard < n * 10) {
        const r = group[idx % n];
        const step = residualCents > 0 ? 0.01 : -0.01;
        const candidate = Number((r.dimensionScores[dim.id] + step).toFixed(2));
        if (candidate >= 1 && candidate <= 5) {
          r.dimensionScores[dim.id] = candidate;
          residualCents += residualCents > 0 ? -1 : 1;
        }
        idx++;
        guard++;
      }
    }

    for (const r of group) {
      r.totalAverage = Number(
        (DIMENSIONS.reduce((acc, d) => acc + r.dimensionScores[d.id], 0) / DIMENSIONS.length).toFixed(2)
      );
    }
  }
}

/**
 * Gera uma base simulada onde ambos os CNPJs ultrapassam a meta de 80%
 * (EMBRAPS ~81.4% e RM QUARESMA ~83.6%), com os indicadores da matriz
 * reproduzindo exatamente os valores aprovados pela diretoria.
 */
export function generateSimulatedResponses(employees: Employee[]): QuestionnaireResponse[] {
  const embrapsEmployees = employees.filter(e => e.company === 'EMBRAPS');
  const rmEmployees = employees.filter(e => e.company === 'RM QUARESMA');

  const embrapsTargetCount = Math.round(embrapsEmployees.length * 0.814);
  const rmTargetCount = Math.round(rmEmployees.length * 0.836);

  const selectedEmbraps = selectProportionalEmployees(embrapsEmployees, embrapsTargetCount);
  const selectedRm = selectProportionalEmployees(rmEmployees, rmTargetCount);

  const allSelected = [...selectedEmbraps, ...selectedRm];
  const responses = allSelected.map((emp, idx) => buildRawSimulatedResponse(emp, idx));
  calibrateGroupAverages(responses);

  return responses;
}
