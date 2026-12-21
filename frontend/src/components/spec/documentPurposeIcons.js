import { IconCheckCircle, IconLayers, IconList, IconReview, IconText } from '../common/Icons.jsx'

export const contentIcons = {
  requirement: IconList,
  test: IconCheckCircle,
  structured: IconLayers,
  text: IconText,
  // Existing documents retain their original icons.
  design: IconLayers,
  analysis: IconReview,
}
