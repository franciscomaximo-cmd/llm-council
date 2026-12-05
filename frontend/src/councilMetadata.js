export function deAnonymizeText(text, labelToModel) {
  if (!labelToModel) return text;

  let result = text;
  // Replace each "Resposta X" with the adviser's display name (role · model)
  Object.entries(labelToModel).forEach(([label, model]) => {
    const modelShortName = model.split('/')[1] || model;
    result = result.replace(new RegExp(label, 'g'), `**${modelShortName}**`);
  });
  return result;
}

// The Stage 2 label -> model mapping and the aggregate ranking are not saved with the
// conversation. They can be rebuilt: the backend always gives the letters in Stage 1 order
// (council.py: zip(labels, stage1_results)), also when a fallback model answered.
// Conversations saved before the Portuguese prompts used "Response X" instead of "Resposta X".
export function rebuildMetadata(stage1 = [], stage2 = []) {
  const labelToModel = {};
  stage1.forEach((result, i) => {
    const letter = String.fromCharCode(65 + i);
    labelToModel[`Resposta ${letter}`] = result.model;
    labelToModel[`Response ${letter}`] = result.model;
  });

  // Same calculation as calculate_aggregate_rankings in council.py
  const positions = {};
  for (const review of stage2) {
    (review.parsed_ranking || []).forEach((label, i) => {
      const model = labelToModel[label];
      if (model) (positions[model] ??= []).push(i + 1);
    });
  }
  const aggregateRankings = Object.entries(positions)
    .map(([model, p]) => ({
      model,
      average_rank: p.reduce((a, b) => a + b, 0) / p.length,
      rankings_count: p.length,
    }))
    .sort((a, b) => a.average_rank - b.average_rank);

  return { label_to_model: labelToModel, aggregate_rankings: aggregateRankings };
}
