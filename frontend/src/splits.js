// On a split (or a CEDEAR ratio change) one unit becomes `ratio` units worth 1/ratio each: the price drops and nobody
// loses anything. `date` is the first day at the new price.

/** Prices in today's units, to measure how much the asset really moved. The chart itself shows the original ones. */
export const adjustForSplits = (history, splits = []) => history.map(point => {
  const ratio = splits.reduce((product, split) => (split.date > point.date ? product * split.ratio : product), 1);
  if (ratio === 1) return point;
  return { ...point, price_usd: point.price_usd / ratio, price_ars: point.price_ars / ratio };
});

/** The splits whose jump is visible in these points, each on the first point that has the new price. */
export const visibleSplits = (points, splits = []) => splits
  .map(split => ({ ...split, index: points.findIndex(point => point.date >= split.date) }))
  .filter(({ index }) => index > 0)
  .map(({ index, ...split }) => ({ ...split, date: points[index].date }));
