import type { DragEvent, KeyboardEvent, MouseEvent } from 'react';
import { isFolder, ROOT_ID, type FolderNode, type View } from '../types';
import type { TreeIndex } from '../lib/tree';
import { Icon } from './Icon';

interface SidebarProps {
  open: boolean;
  hasData: boolean;
  root: FolderNode;
  index: TreeIndex;
  view: View;
  expanded: Set<string>;
  dragIds: string[];
  dropTargetId: string | null;
  tagDropTarget?: string | null;
  recentCount: number;
  weekCount: number;
  healthChecked: boolean;
  healthUnreachable: number;
  onClose: () => void;
  onToggle: (folderId: string) => void;
  onSelectFolder: (folderId: string) => void;
  onFindDuplicates: () => void;
  onOpenRecent: () => void;
  onOpenWeek: () => void;
  onOpenHealth: () => void;
  onImportClick: () => void;
  onRenameFolder: (folder: FolderNode) => void;
  onFolderContextMenu?: (event: MouseEvent, folder: FolderNode) => void;
  onTagClick?: (tag: string) => void;
  onTagContextMenu?: (event: MouseEvent, tag: string) => void;
  onTagDragOver?: (event: DragEvent, tag: string) => void;
  onTagDragLeave?: (tag: string) => void;
  onTagDrop?: (event: DragEvent, tag: string) => void;
  onFolderDragStart: (event: DragEvent, folder: FolderNode) => void;
  onFolderDragOver: (event: DragEvent, folderId: string) => void;
  onFolderDragLeave: (folderId: string) => void;
  onFolderDrop: (event: DragEvent, folderId: string) => void;
  onDragEnd: () => void;
}

const REPO_URL = 'https://github.com/Owner9953/Harbor';

export function Sidebar({
  open,
  hasData,
  root,
  index,
  view,
  expanded,
  dragIds,
  dropTargetId,
  tagDropTarget = null,
  recentCount,
  weekCount,
  healthChecked,
  healthUnreachable,
  onClose,
  onToggle,
  onSelectFolder,
  onFindDuplicates,
  onOpenRecent,
  onOpenWeek,
  onOpenHealth,
  onImportClick,
  onRenameFolder,
  onFolderContextMenu,
  onTagClick,
  onTagContextMenu,
  onTagDragOver,
  onTagDragLeave,
  onTagDrop,
  onFolderDragStart,
  onFolderDragOver,
  onFolderDragLeave,
  onFolderDrop,
  onDragEnd,
}: SidebarProps) {
  const folderCount = Math.max(0, index.folders.length - 1);

  const handleRowKeyDown = (event: KeyboardEvent, folderId: string, hasChildren: boolean) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelectFolder(folderId);
    } else if (event.key === 'ArrowRight' && hasChildren && !expanded.has(folderId)) {
      event.preventDefault();
      onToggle(folderId);
    } else if (event.key === 'ArrowLeft' && hasChildren && expanded.has(folderId)) {
      event.preventDefault();
      onToggle(folderId);
    }
  };

  const renderFolder = (folder: FolderNode, depth: number) => {
    const isRoot = folder.id === ROOT_ID;
    const subfolders = folder.children.filter(isFolder);
    const hasChildren = subfolders.length > 0;
    const isExpanded = expanded.has(folder.id);
    const isActive = view.type === 'folder' && view.folderId === folder.id;
    const isDropTarget = dropTargetId === folder.id;
    const isDragging = dragIds.includes(folder.id);
    const count = index.counts.get(folder.id) ?? 0;

    const handleClick = (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest('button')) return;
      onSelectFolder(folder.id);
    };

    return (
      <div key={folder.id} className="tree-branch" role="none">
        <div
          className={[
            'tree-row',
            isActive ? 'is-active' : '',
            isDropTarget ? 'is-drop-target' : '',
            isDragging ? 'is-dragging' : '',
            isRoot ? 'is-root' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ paddingLeft: 8 + depth * 15 }}
          role="treeitem"
          aria-level={depth + 1}
          aria-expanded={hasChildren ? isExpanded : undefined}
          aria-selected={isActive}
          tabIndex={0}
          data-folder-id={folder.id}
          title={isRoot ? 'All bookmarks' : folder.title}
          onClick={handleClick}
          onContextMenu={(event) => {
            event.preventDefault();
            onFolderContextMenu?.(event, folder);
          }}
          onKeyDown={(event) => handleRowKeyDown(event, folder.id, hasChildren)}
          draggable={!isRoot}
          onDragStart={(event) => onFolderDragStart(event, folder)}
          onDragEnd={onDragEnd}
          onDragOver={(event) => onFolderDragOver(event, folder.id)}
          onDragLeave={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
              onFolderDragLeave(folder.id);
            }
          }}
          onDrop={(event) => onFolderDrop(event, folder.id)}
        >
          {hasChildren ? (
            <button
              type="button"
              className={`tree-chevron${isExpanded ? ' is-open' : ''}`}
              aria-label={isExpanded ? `Collapse ${folder.title}` : `Expand ${folder.title}`}
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                onToggle(folder.id);
              }}
            >
              <Icon name="chevronRight" size={14} />
            </button>
          ) : (
            <span className="tree-chevron-spacer" aria-hidden="true" />
          )}

          <span className="tree-folder-icon" aria-hidden="true">
            <Icon
              name={isRoot ? 'layers' : hasChildren && isExpanded ? 'folderOpen' : 'folder'}
              size={17}
            />
          </span>
          <span className="tree-name">{isRoot ? 'All bookmarks' : folder.title}</span>
          <span className="tree-count" aria-label={`${count} bookmarks`}>
            {count.toLocaleString('en-US')}
          </span>
          {!isRoot && (
            <button
              type="button"
              className="tree-edit"
              aria-label={`Rename ${folder.title}`}
              title="Rename folder"
              onClick={(event) => {
                event.stopPropagation();
                onRenameFolder(folder);
              }}
            >
              <Icon name="edit" size={14} />
            </button>
          )}
        </div>

        {hasChildren && isExpanded && (
          <div role="group">
            {subfolders.map((child) => renderFolder(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className={`sidebar${open ? ' is-open' : ''}`} aria-label="Bookmarks sidebar">
      <div className="brand-row">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="bookmark" size={19} />
          </span>
          <span className="brand-text">
            <span className="brand-name">Harbor</span>
            <span className="brand-sub">Bookmark manager</span>
          </span>
        </div>
        <button type="button" className="icon-btn sidebar-close" aria-label="Close sidebar" onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </div>

      <div className="sidebar-import">
        <button type="button" className="btn btn-primary import-btn" onClick={onImportClick}>
          <Icon name="upload" size={17} />
          Import bookmarks
        </button>
        <p className="drop-hint">or drop HTML, JSON or CSV files anywhere on the page</p>
      </div>

      {hasData ? (
        <>
          <div className="mini-stats" aria-label="Library summary">
            <div className="mini-stat">
              <span className="mini-stat-value">{index.allBookmarks.length.toLocaleString('en-US')}</span>
              <span className="mini-stat-label">bookmarks</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-value">{folderCount.toLocaleString('en-US')}</span>
              <span className="mini-stat-label">folders</span>
            </div>
          </div>

          <nav className="sidebar-views" aria-label="Smart views">
            <button
              type="button"
              className={`sidebar-nav-btn${view.type === 'recent' ? ' is-active' : ''}`}
              aria-current={view.type === 'recent' ? 'page' : undefined}
              onClick={onOpenRecent}
            >
              <span className="sidebar-nav-icon">
                <Icon name="clock" size={17} />
              </span>
              <span className="sidebar-nav-label">Recently added</span>
              <span className="sidebar-nav-badge" aria-label={`${recentCount} recent bookmarks`}>
                {recentCount.toLocaleString('en-US')}
              </span>
            </button>
            <button
              type="button"
              className={`sidebar-nav-btn${view.type === 'week' ? ' is-active' : ''}`}
              aria-current={view.type === 'week' ? 'page' : undefined}
              onClick={onOpenWeek}
            >
              <span className="sidebar-nav-icon">
                <Icon name="calendar" size={17} />
              </span>
              <span className="sidebar-nav-label">Added this week</span>
              <span className="sidebar-nav-badge" aria-label={`${weekCount} bookmarks from this week`}>
                {weekCount.toLocaleString('en-US')}
              </span>
            </button>
            <button
              type="button"
              className={`sidebar-nav-btn${view.type === 'duplicates' ? ' is-active' : ''}`}
              aria-current={view.type === 'duplicates' ? 'page' : undefined}
              onClick={onFindDuplicates}
            >
              <span className="sidebar-nav-icon">
                <Icon name="duplicate" size={17} />
              </span>
              <span className="sidebar-nav-label">Find duplicates</span>
              <span
                className={`sidebar-nav-badge${index.duplicateExtras > 0 ? ' has-items' : ''}`}
                aria-label={`${index.duplicateExtras} extra copies`}
              >
                {index.duplicateExtras.toLocaleString('en-US')}
              </span>
            </button>
            <button
              type="button"
              className={`sidebar-nav-btn${view.type === 'health' ? ' is-active' : ''}`}
              aria-current={view.type === 'health' ? 'page' : undefined}
              onClick={onOpenHealth}
            >
              <span className="sidebar-nav-icon">
                <Icon name="pulse" size={17} />
              </span>
              <span className="sidebar-nav-label">Link check</span>
              {healthChecked && (
                <span
                  className={`sidebar-nav-badge${healthUnreachable > 0 ? ' has-items' : ''}`}
                  aria-label={`${healthUnreachable} links did not answer`}
                >
                  {healthUnreachable.toLocaleString('en-US')}
                </span>
              )}
            </button>
          </nav>

          {index.allTags.length > 0 && (
            <>
              <div className="tree-heading">
                <span>Tags</span>
                <span className="tree-heading-count">{index.allTags.length}</span>
              </div>
              <div className="tag-list" aria-label="Tags">
                {index.allTags.map((tag) => {
                  const isActive = view.type === 'tag' && view.tag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      className={[
                        'tag-list-item',
                        isActive ? 'is-active' : '',
                        tagDropTarget === tag ? 'is-drop-target' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-current={isActive ? 'page' : undefined}
                      title={`Show bookmarks tagged ${tag}. Drop bookmarks here to add this tag.`}
                      onClick={() => onTagClick?.(tag)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        onTagContextMenu?.(event, tag);
                      }}
                      onDragOver={(event) => onTagDragOver?.(event, tag)}
                      onDragLeave={() => onTagDragLeave?.(tag)}
                      onDrop={(event) => onTagDrop?.(event, tag)}
                    >
                      <Icon name="tag" size={14} />
                      <span>{tag}</span>
                      <span className="tag-list-count">
                        {(index.bookmarksByTag.get(tag)?.length ?? 0).toLocaleString('en-US')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="tree-heading">
            <span>Folders</span>
            <span className="tree-heading-count">{folderCount}</span>
          </div>

          <nav className="folder-tree" role="tree" aria-label="Folders">
            {renderFolder(root, 0)}
          </nav>
        </>
      ) : (
        <div className="sidebar-onboarding">
          <div className="onboarding-step">
            <span className="step-num">1</span>
            <span>Export bookmarks from your browser as an HTML file.</span>
          </div>
          <div className="onboarding-step">
            <span className="step-num">2</span>
            <span>Import one or more files here. The folder tree appears on this side.</span>
          </div>
          <div className="onboarding-step">
            <span className="step-num">3</span>
            <span>Edit, then export a clean file any browser can import.</span>
          </div>
        </div>
      )}

      <div className="sidebar-footer">
        <span className="footer-lock">
          <Icon name="lock" size={13} />
        </span>
        <span className="footer-text">
          <span>Saved in this browser. Nothing is uploaded.</span>
          <a className="footer-repo" href={REPO_URL} target="_blank" rel="noreferrer">
            Open source on GitHub
          </a>
        </span>
      </div>
    </aside>
  );
}
