import { closing, designBlocks, detailsFor, heading, interfaceSections, markersFor, scope } from './tdkDesignA.js';

export const purpose = {
  content: 'structured',
  sections: [
    ...scope(),
    heading(
      'arayuzler',
      1,
      'Arayüz Tasarımı',
      'Interface Design',
      'Arayüzlerin amaçlarını, ortak tasarım kurallarını ve tarafların sorumluluklarını açıklayın.',
      'Describe the purpose of each interface, shared design conventions and responsibilities of each party.',
      { field: 'arayuzler', action: 'interfaces', auto: 'interfaces' },
    ),
    ...interfaceSections(18),
    ...closing(
      'Arayüzlerden sistem veya KE gereksinimlerine ve bu gereksinimlerden arayüzlere bağlantıları inceleyin.',
      'Review links from interfaces to system or configuration item requirements and back to the affected interfaces.',
    ),
  ],
};

export const fields = detailsFor(purpose);
export const markers = markersFor('tdk18', fields);

export function blocks(ctx, helpers) {
  return designBlocks('tdk18', fields, ctx, helpers);
}
