export interface ClassMetricBreakdown {
  label: string;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface ClassificationMetricsResult {
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  totalSamples: number;
  perClass: ClassMetricBreakdown[];
}

export interface LinkageMetricsResult {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
  totalSamples: number;
}

/**
 * Normalizes Gemini free-text department labels onto the canonical MP 181 taxonomy
 * used by the evaluation set without masking genuine cross-department errors.
 */
export function canonicalizeDepartment(raw: string): string {
  const value = raw.trim().toLowerCase();

  if (
    value.includes('public health engineering') ||
    value.includes('(phe)') ||
    /\bphe\b/.test(value) ||
    value.includes('water supply') ||
    value.includes('jal nigam')
  ) {
    return 'Public Health Engineering (PHE)';
  }

  if (
    value.includes('energy') ||
    value.includes('discom') ||
    value.includes('electricity') ||
    value.includes('power') ||
    value.includes('mpeb') ||
    value.includes('mpmkvvcl') ||
    value.includes('mppkvvcl')
  ) {
    return 'Energy Department';
  }

  if (
    value.includes('public works') ||
    value.includes('(pwd)') ||
    /\bpwd\b/.test(value)
  ) {
    return 'Public Works Department (PWD)';
  }

  if (
    value.includes('urban administration') ||
    value.includes('urban development') ||
    value.includes('municipal') ||
    value.includes('nagar nigam') ||
    value.includes('nagar palika') ||
    value.includes('uadd')
  ) {
    return 'Urban Administration and Development Department';
  }

  if (
    value.includes('school education') ||
    value.includes('education') ||
    value.includes('higher education')
  ) {
    return 'School Education Department';
  }

  return raw.trim();
}

/**
 * Normalizes Gemini free-text category labels onto the 5 evaluation categories.
 */
export function canonicalizeCategory(raw: string): string {
  const value = raw.trim().toLowerCase();

  if (
    value.includes('water') ||
    value.includes('pipeline') ||
    value.includes('booster')
  ) {
    return 'Water Supply';
  }

  if (
    value.includes('electric') ||
    value.includes('power') ||
    value.includes('voltage') ||
    value.includes('transformer') ||
    value.includes('outage')
  ) {
    return 'Electricity / Power Outage';
  }

  if (
    value.includes('sanitation') ||
    value.includes('solid waste') ||
    value.includes('garbage') ||
    value.includes('waste') ||
    value.includes('cleanliness')
  ) {
    return 'Sanitation & Solid Waste';
  }

  if (
    value.includes('road') ||
    value.includes('drain') ||
    value.includes('culvert') ||
    value.includes('pothole') ||
    value.includes('sewage') ||
    value.includes('streetlight')
  ) {
    return 'Roads & Drainage';
  }

  if (
    value.includes('scholarship') ||
    value.includes('school') ||
    value.includes('education') ||
    value.includes('certificate') ||
    value.includes('admin') ||
    value.includes('hostel')
  ) {
    return 'Scholarship / Admin';
  }

  return raw.trim();
}

/**
 * Computes exact macro-averaged Precision, Recall, and F1 across all observed
 * and ground-truth classes from actual TP / FP / FN counts.
 */
export function computeClassificationMetrics(
  predictions: string[],
  groundTruths: string[]
): ClassificationMetricsResult {
  if (predictions.length === 0 || predictions.length !== groundTruths.length) {
    throw new Error(
      'Predictions and groundTruths must be non-empty arrays of equal length.'
    );
  }

  const classes = Array.from(new Set([...groundTruths, ...predictions])).sort();
  const totalSamples = groundTruths.length;
  let correctCount = 0;

  for (let i = 0; i < totalSamples; i++) {
    if (predictions[i] === groundTruths[i]) {
      correctCount += 1;
    }
  }

  const perClass: ClassMetricBreakdown[] = classes.map((label) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let support = 0;

    for (let i = 0; i < totalSamples; i++) {
      const pred = predictions[i];
      const truth = groundTruths[i];
      if (truth === label) support += 1;
      if (pred === label && truth === label) tp += 1;
      else if (pred === label && truth !== label) fp += 1;
      else if (pred !== label && truth === label) fn += 1;
    }

    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 =
      precision + recall > 0
        ? (2 * precision * recall) / (precision + recall)
        : 0;

    return {
      label,
      tp,
      fp,
      fn,
      precision,
      recall,
      f1,
      support,
    };
  });

  const precision =
    perClass.reduce((sum, item) => sum + item.precision, 0) / perClass.length;
  const recall =
    perClass.reduce((sum, item) => sum + item.recall, 0) / perClass.length;
  const f1 =
    perClass.reduce((sum, item) => sum + item.f1, 0) / perClass.length;

  return {
    precision,
    recall,
    f1,
    accuracy: correctCount / totalSamples,
    totalSamples,
    perClass,
  };
}

/**
 * Computes exact binary Precision, Recall, and F1 for semantic cluster linkage
 * (true = linked to an existing cluster, false = routed to unassigned review).
 */
export function computeLinkageMetrics(
  predictedLinked: boolean[],
  expectedLinked: boolean[]
): LinkageMetricsResult {
  if (
    predictedLinked.length === 0 ||
    predictedLinked.length !== expectedLinked.length
  ) {
    throw new Error(
      'predictedLinked and expectedLinked must be non-empty arrays of equal length.'
    );
  }

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  const totalSamples = expectedLinked.length;

  for (let i = 0; i < totalSamples; i++) {
    const pred = predictedLinked[i];
    const exp = expectedLinked[i];

    if (pred && exp) tp += 1;
    else if (pred && !exp) fp += 1;
    else if (!pred && !exp) tn += 1;
    else fn += 1;
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 =
    precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : 0;

  return {
    tp,
    fp,
    tn,
    fn,
    precision,
    recall,
    f1,
    accuracy: (tp + tn) / totalSamples,
    totalSamples,
  };
}
