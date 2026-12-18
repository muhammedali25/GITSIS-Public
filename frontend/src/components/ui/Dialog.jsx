import Modal from '../common/Modal.jsx'

// Standart iki eylem için açık yuvalar. Özel araç çubukları kendi sıralarını belirler.
export default function Dialog({ primaryAction, cancelAction, footer, ...props }) {
  const actions = (primaryAction || cancelAction) && (
    <>
      {primaryAction}
      {cancelAction}
    </>
  )
  return <Modal {...props} footer={footer ?? actions} />
}
