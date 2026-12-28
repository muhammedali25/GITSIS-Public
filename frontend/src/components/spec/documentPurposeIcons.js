import { themed } from '../common/actionIcons.js'
import {
  IconCheckCircle,
  IconCloudLink,
  IconFlask,
  IconLayers,
  IconList,
  IconReview,
  IconText,
} from '../common/Icons.jsx'

export const contentIcons = {
  requirement: IconList,
  test: themed(IconCheckCircle, IconFlask),
  structured: IconLayers,
  text: IconText,
  cloud: IconCloudLink,
  // Existing documents retain their original icons.
  design: IconLayers,
  analysis: IconReview,
}
