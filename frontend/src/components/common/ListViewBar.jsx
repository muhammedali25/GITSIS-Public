import ViewBar from './ViewBar.jsx'

/** Liste sayfalarının görünüm eylemlerini ortak çubuğa bağlar. */
export default function ListViewBar({ view, catalog, canShare, compactMenu = false, children }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ViewBar
        compactMenu={compactMenu}
        views={view.views}
        selected={view.selected}
        selectedId={view.selectedId}
        onSelect={view.selectView}
        dirty={view.dirty}
        catalog={catalog}
        columnLayout={view.columnLayout}
        onColumnLayout={view.setColumnLayout}
        rowLayout={view.rowLayout}
        onRowLayout={view.setRowLayout}
        onSave={view.update}
        onSaveAs={view.saveAs}
        onMakeDefault={view.makeDefault}
        onRename={view.rename}
        onDelete={view.remove}
        canShare={canShare}
      >
        {children}
      </ViewBar>
      {view.error && (
        <p role="alert" className="text-xs text-ui-err">
          {view.error}
        </p>
      )}
    </div>
  )
}
