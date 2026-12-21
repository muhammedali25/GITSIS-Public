import { closing, designBlocks, detailsFor, heading, interfaceSections, markersFor, scope } from './tdkDesignA.js';

export const purpose = {
  content: 'requirement',
  sections: [
    ...scope(),
    heading(
      'gereksinimler',
      1,
      'Gereksinimler',
      'Requirements',
      'Her gereksinimi benzersiz bir kodla kaydedin. Hangi tarafın hangi koşulda ne sağlaması gerektiğini belirtin.',
      'Assign a unique ID to each requirement. State which endpoint must provide what and under which conditions.',
      { action: 'interfaces', auto: 'interfaces' },
    ),
    ...interfaceSections(17),
    heading(
      'oncelikler',
      2,
      'Gereksinimlerin Önceliği ve Kritikliği',
      'Precedence and Criticality of Requirements',
      'Öncelik sırasını, ağırlıkları ve emniyet, güvenlik veya gizlilik açısından kritik maddeleri belirtin.',
      'Identify priorities, relative weights and requirements critical to safety, security or privacy.',
      { field: 'oncelikler', auto: 'requirements' },
    ),
    heading(
      'yontemler',
      1,
      'Vasıflandırma Yöntemleri',
      'Qualification Provisions',
      'Her gereksinim için planlanan yöntemi ve bağlı testleri inceleyin. Özel ekipmanı ve kabul sınırlarını açıklayın.',
      'Review planned methods and linked tests for each requirement. Specify special equipment and acceptance limits.',
      { field: 'yontemler', action: 'tests', auto: 'requirements' },
    ),
    ...closing(
      'Arayüz gereksinimlerinin üst ve alt maddelerle bağlantılarını inceleyin. İzlenemeyen maddelerin kaynağını açıklayın.',
      'Check parent and child links for interface requirements. Explain the origin of any untraced requirements.',
    ),
  ],
};

export const fields = detailsFor(purpose);
export const markers = markersFor('tdk17', fields, ['agirlik', 'vasif', 'baglar']);

export function blocks(ctx, helpers) {
  return designBlocks('tdk17', fields, ctx, helpers);
}
