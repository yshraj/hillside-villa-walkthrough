// What visitors read for each viewpoint. The ids and data titles stay as generated; only the words shown change.
export const VIEW_NAMES = {
  approach: 'Approach', street: 'Street', entry: 'Entrance', garden: 'Garden', rear: 'Pool side',
  living: 'Living room', dining: 'Dining room', kitchen: 'Kitchen', hall: 'Entry passage', olive: 'Olive suite',
  inlay: 'Inlay bath', store: 'Utility', wash: 'Powder room', cupboard: 'Garage lobby', stair: 'Stair',
  family: 'Family lounge', landing: 'Upper passage', ochre: 'Ochre suite', bath: 'Brass bath', veranda: 'Verandah',
  graphite: 'Graphite suite', indigo: 'Indigo bath', roof: 'Roof terrace', deck: 'Pergola lounge',
};
export const viewName = (vp) => VIEW_NAMES[vp.id] ?? vp.title;
