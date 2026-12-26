import { useState, type FormEvent } from 'react';
import { PROJECT_COLORS, TAG_COLORS } from '../core/constants';
import type { Project, Tag } from '../core/types';
import { viewKey, type SidebarCounts, type View } from '../core/views';
import { useI18n, type MessageKey } from '../i18n';
import { Icon, type IconName } from './Icon';
import { Logo } from './Logo';

interface SidebarProps {
  projects: Project[];
  tags: Tag[];
  counts: SidebarCounts;
  view: View;
  collapsed: boolean;
  onSelectView: (view: View) => void;
  onToggleCollapse: () => void;
  onAddProject: (name: string, color: string) => Promise<boolean>;
  onUpdateProject: (id: string, patch: { name?: string; color?: string }) => Promise<boolean>;
  onDeleteProject: (id: string) => Promise<void>;
  onAddTag: (name: string, color: string) => Promise<boolean>;
  onUpdateTag: (id: string, patch: { name?: string; color?: string }) => Promise<boolean>;
  onDeleteTag: (id: string) => Promise<void>;
  onOpenSettings: () => void;
}

interface SmartViewItem {
  view: View;
  label: MessageKey;
  icon: IconName;
  count?: number;
}

function ColorPicker({
  colors,
  value,
  onChange,
  ariaLabel,
}: {
  colors: readonly string[];
  value: string;
  onChange: (color: string) => void;
  ariaLabel: string;
}) {
  return (
    <div className="color-picker" role="group" aria-label={ariaLabel}>
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          className={`color-swatch${color === value ? ' color-swatch--selected' : ''}`}
          style={{ backgroundColor: color }}
          onClick={() => onChange(color)}
          aria-label={color}
          aria-pressed={color === value}
        />
      ))}
    </div>
  );
}

export function Sidebar({
  projects,
  tags,
  counts,
  view,
  collapsed,
  onSelectView,
  onToggleCollapse,
  onAddProject,
  onUpdateProject,
  onDeleteProject,
  onAddTag,
  onUpdateTag,
  onDeleteTag,
  onOpenSettings,
}: SidebarProps) {
  const { t } = useI18n();
  const activeKey = viewKey(view);

  const [newProject, setNewProject] = useState({
    open: false,
    name: '',
    color: PROJECT_COLORS[0] as string,
    error: null as string | null,
  });
  const [editingProject, setEditingProject] = useState({
    id: null as string | null,
    name: '',
    color: PROJECT_COLORS[0] as string,
    error: null as string | null,
  });
  const [newTag, setNewTag] = useState({
    open: false,
    name: '',
    color: TAG_COLORS[0] as string,
    error: null as string | null,
  });
  const [editingTag, setEditingTag] = useState({
    id: null as string | null,
    name: '',
    color: TAG_COLORS[0] as string,
    error: null as string | null,
  });

  const smartViews: SmartViewItem[] = [
    { view: { kind: 'inbox' }, label: 'nav.inbox', icon: 'inbox', count: counts.inbox },
    { view: { kind: 'today' }, label: 'nav.today', icon: 'today', count: counts.today },
    { view: { kind: 'upcoming' }, label: 'nav.upcoming', icon: 'upcoming', count: counts.upcoming },
    { view: { kind: 'calendar' }, label: 'nav.calendar', icon: 'calendar' },
    { view: { kind: 'all' }, label: 'nav.all', icon: 'all' },
    { view: { kind: 'stats' }, label: 'nav.stats', icon: 'stats' },
  ];

  const submitNewProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ok = await onAddProject(newProject.name, newProject.color);
    if (ok) {
      setNewProject({ open: false, name: '', color: PROJECT_COLORS[0] as string, error: null });
    } else {
      setNewProject((current) => ({ ...current, error: t('form.errorName') }));
    }
  };

  const submitEditProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingProject.id === null) {
      return;
    }
    const ok = await onUpdateProject(editingProject.id, {
      name: editingProject.name,
      color: editingProject.color,
    });
    if (ok) {
      setEditingProject({ id: null, name: '', color: PROJECT_COLORS[0] as string, error: null });
    } else {
      setEditingProject((current) => ({ ...current, error: t('form.errorName') }));
    }
  };

  const submitNewTag = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ok = await onAddTag(newTag.name, newTag.color);
    if (ok) {
      setNewTag({ open: false, name: '', color: TAG_COLORS[0] as string, error: null });
    } else {
      setNewTag((current) => ({ ...current, error: t('form.errorTagName') }));
    }
  };

  const submitEditTag = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingTag.id === null) {
      return;
    }
    const ok = await onUpdateTag(editingTag.id, {
      name: editingTag.name,
      color: editingTag.color,
    });
    if (ok) {
      setEditingTag({ id: null, name: '', color: TAG_COLORS[0] as string, error: null });
    } else {
      setEditingTag((current) => ({ ...current, error: t('form.errorTagName') }));
    }
  };

  if (collapsed) {
    return (
      <aside className="sidebar sidebar--collapsed" aria-label="Sidebar">
        <div className="sidebar-collapsed-top">
          <Logo size={28} />
          <button
            type="button"
            className="sidebar-icon-button"
            onClick={onToggleCollapse}
            title={t('nav.expandSidebar')}
            aria-label={t('nav.expandSidebar')}
          >
            <Icon name="menu" />
          </button>
        </div>
        <nav className="sidebar-collapsed-nav">
          {smartViews.map((item) => (
            <button
              key={viewKey(item.view)}
              type="button"
              className={`sidebar-icon-button${activeKey === viewKey(item.view) ? ' sidebar-icon-button--active' : ''}`}
              onClick={() => onSelectView(item.view)}
              title={t(item.label)}
              aria-label={t(item.label)}
            >
              <Icon name={item.icon} />
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-icon-button"
            onClick={onOpenSettings}
            title={t('nav.settings')}
            aria-label={t('nav.settings')}
          >
            <Icon name="settings" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="sidebar" aria-label="Sidebar">
      <div className="sidebar-header">
        <div className="sidebar-brand">
          <Logo size={30} />
          <div className="sidebar-brand-text">
            <span className="sidebar-brand-name">Nestdo</span>
            <span className="sidebar-brand-tagline">{t('app.tagline')}</span>
          </div>
        </div>
        <button
          type="button"
          className="sidebar-icon-button"
          onClick={onToggleCollapse}
          title={t('nav.collapseSidebar')}
          aria-label={t('nav.collapseSidebar')}
        >
          <Icon name="menu" size={16} />
        </button>
      </div>

      <nav className="sidebar-scroll" aria-label="Views">
        <ul className="sidebar-nav-list">
          {smartViews.map((item) => (
            <li key={viewKey(item.view)}>
              <button
                type="button"
                className={`sidebar-item${activeKey === viewKey(item.view) ? ' sidebar-item--active' : ''}`}
                onClick={() => onSelectView(item.view)}
              >
                <Icon name={item.icon} size={17} />
                <span className="sidebar-item-label">{t(item.label)}</span>
                {item.count !== undefined && item.count > 0 && (
                  <span className="sidebar-item-count">{item.count}</span>
                )}
              </button>
            </li>
          ))}
        </ul>

        <section className="sidebar-section">
          <div className="sidebar-section-header">
            <span>{t('nav.projects')}</span>
            <button
              type="button"
              className="sidebar-add-button"
              title={t('nav.addProject')}
              aria-label={t('nav.addProject')}
              onClick={() =>
                setNewProject((current) => ({ ...current, open: !current.open, error: null }))
              }
            >
              <Icon name="plus" size={14} />
            </button>
          </div>
          <ul className="sidebar-nav-list">
            {projects.map((project) => {
              const key = `project:${project.id}`;
              const editing = editingProject.id === project.id;
              return (
                <li key={project.id}>
                  {editing ? (
                    <form className="sidebar-inline-form" onSubmit={submitEditProject}>
                      <input
                        className="sidebar-input"
                        type="text"
                        value={editingProject.name}
                        autoFocus
                        onChange={(event) =>
                          setEditingProject((current) => ({
                            ...current,
                            name: event.target.value,
                            error: null,
                          }))
                        }
                        aria-label={t('form.projectNamePlaceholder')}
                      />
                      <ColorPicker
                        colors={PROJECT_COLORS}
                        value={editingProject.color}
                        ariaLabel={t('form.color')}
                        onChange={(color) =>
                          setEditingProject((current) => ({ ...current, color }))
                        }
                      />
                      {editingProject.error !== null && (
                        <p className="sidebar-form-error" role="alert">
                          {editingProject.error}
                        </p>
                      )}
                      <div className="sidebar-form-actions">
                        <button className="todo-action todo-action--primary" type="submit">
                          {t('form.save')}
                        </button>
                        <button
                          className="todo-action"
                          type="button"
                          onClick={() =>
                            setEditingProject({
                              id: null,
                              name: '',
                              color: PROJECT_COLORS[0] as string,
                              error: null,
                            })
                          }
                        >
                          {t('form.cancel')}
                        </button>
                        <button
                          className="todo-action todo-action--danger"
                          type="button"
                          onClick={() => {
                            void onDeleteProject(project.id).then(() =>
                              setEditingProject({
                                id: null,
                                name: '',
                                color: PROJECT_COLORS[0] as string,
                                error: null,
                              }),
                            );
                          }}
                        >
                          {t('form.delete')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="sidebar-item-row">
                      <button
                        type="button"
                        className={`sidebar-item${activeKey === key ? ' sidebar-item--active' : ''}`}
                        onClick={() => onSelectView({ kind: 'project', projectId: project.id })}
                      >
                        <span
                          className="sidebar-color-dot"
                          style={{ backgroundColor: project.color }}
                          aria-hidden="true"
                        />
                        <span className="sidebar-item-label">{project.name}</span>
                        {(counts.projects[project.id] ?? 0) > 0 && (
                          <span className="sidebar-item-count">
                            {counts.projects[project.id]}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="sidebar-edit-button"
                        title={t('form.edit')}
                        aria-label={`${t('form.edit')} ${project.name}`}
                        onClick={() =>
                          setEditingProject({
                            id: project.id,
                            name: project.name,
                            color: project.color,
                            error: null,
                          })
                        }
                      >
                        <Icon name="edit" size={13} />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {newProject.open && (
            <form className="sidebar-inline-form" onSubmit={submitNewProject}>
              <input
                className="sidebar-input"
                type="text"
                placeholder={t('form.projectNamePlaceholder')}
                value={newProject.name}
                autoFocus
                onChange={(event) =>
                  setNewProject((current) => ({
                    ...current,
                    name: event.target.value,
                    error: null,
                  }))
                }
                aria-label={t('form.projectNamePlaceholder')}
              />
              <ColorPicker
                colors={PROJECT_COLORS}
                value={newProject.color}
                ariaLabel={t('form.color')}
                onChange={(color) => setNewProject((current) => ({ ...current, color }))}
              />
              {newProject.error !== null && (
                <p className="sidebar-form-error" role="alert">
                  {newProject.error}
                </p>
              )}
              <div className="sidebar-form-actions">
                <button className="todo-action todo-action--primary" type="submit">
                  {t('form.add')}
                </button>
                <button
                  className="todo-action"
                  type="button"
                  onClick={() =>
                    setNewProject({
                      open: false,
                      name: '',
                      color: PROJECT_COLORS[0] as string,
                      error: null,
                    })
                  }
                >
                  {t('form.cancel')}
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="sidebar-section">
          <div className="sidebar-section-header">
            <span>{t('nav.tags')}</span>
            <button
              type="button"
              className="sidebar-add-button"
              title={t('nav.addTag')}
              aria-label={t('nav.addTag')}
              onClick={() => setNewTag((current) => ({ ...current, open: !current.open, error: null }))}
            >
              <Icon name="plus" size={14} />
            </button>
          </div>
          <ul className="sidebar-nav-list">
            {tags.map((tag) => {
              const key = `tag:${tag.id}`;
              const editing = editingTag.id === tag.id;
              return (
                <li key={tag.id}>
                  {editing ? (
                    <form className="sidebar-inline-form" onSubmit={submitEditTag}>
                      <input
                        className="sidebar-input"
                        type="text"
                        value={editingTag.name}
                        autoFocus
                        onChange={(event) =>
                          setEditingTag((current) => ({
                            ...current,
                            name: event.target.value,
                            error: null,
                          }))
                        }
                        aria-label={t('form.tagNamePlaceholder')}
                      />
                      <ColorPicker
                        colors={TAG_COLORS}
                        value={editingTag.color}
                        ariaLabel={t('form.color')}
                        onChange={(color) => setEditingTag((current) => ({ ...current, color }))}
                      />
                      {editingTag.error !== null && (
                        <p className="sidebar-form-error" role="alert">
                          {editingTag.error}
                        </p>
                      )}
                      <div className="sidebar-form-actions">
                        <button className="todo-action todo-action--primary" type="submit">
                          {t('form.save')}
                        </button>
                        <button
                          className="todo-action"
                          type="button"
                          onClick={() =>
                            setEditingTag({
                              id: null,
                              name: '',
                              color: TAG_COLORS[0] as string,
                              error: null,
                            })
                          }
                        >
                          {t('form.cancel')}
                        </button>
                        <button
                          className="todo-action todo-action--danger"
                          type="button"
                          onClick={() => {
                            void onDeleteTag(tag.id).then(() =>
                              setEditingTag({
                                id: null,
                                name: '',
                                color: TAG_COLORS[0] as string,
                                error: null,
                              }),
                            );
                          }}
                        >
                          {t('form.delete')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="sidebar-item-row">
                      <button
                        type="button"
                        className={`sidebar-item${activeKey === key ? ' sidebar-item--active' : ''}`}
                        onClick={() => onSelectView({ kind: 'tag', tagId: tag.id })}
                      >
                        <span
                          className="sidebar-color-dot sidebar-color-dot--tag"
                          style={{ backgroundColor: tag.color }}
                          aria-hidden="true"
                        />
                        <span className="sidebar-item-label">{tag.name}</span>
                        {(counts.tags[tag.id] ?? 0) > 0 && (
                          <span className="sidebar-item-count">{counts.tags[tag.id]}</span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="sidebar-edit-button"
                        title={t('form.edit')}
                        aria-label={`${t('form.edit')} ${tag.name}`}
                        onClick={() =>
                          setEditingTag({
                            id: tag.id,
                            name: tag.name,
                            color: tag.color,
                            error: null,
                          })
                        }
                      >
                        <Icon name="edit" size={13} />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {newTag.open && (
            <form className="sidebar-inline-form" onSubmit={submitNewTag}>
              <input
                className="sidebar-input"
                type="text"
                placeholder={t('form.tagNamePlaceholder')}
                value={newTag.name}
                autoFocus
                onChange={(event) =>
                  setNewTag((current) => ({ ...current, name: event.target.value, error: null }))
                }
                aria-label={t('form.tagNamePlaceholder')}
              />
              <ColorPicker
                colors={TAG_COLORS}
                value={newTag.color}
                ariaLabel={t('form.color')}
                onChange={(color) => setNewTag((current) => ({ ...current, color }))}
              />
              {newTag.error !== null && (
                <p className="sidebar-form-error" role="alert">
                  {newTag.error}
                </p>
              )}
              <div className="sidebar-form-actions">
                <button className="todo-action todo-action--primary" type="submit">
                  {t('form.add')}
                </button>
                <button
                  className="todo-action"
                  type="button"
                  onClick={() =>
                    setNewTag({
                      open: false,
                      name: '',
                      color: TAG_COLORS[0] as string,
                      error: null,
                    })
                  }
                >
                  {t('form.cancel')}
                </button>
              </div>
            </form>
          )}
        </section>
      </nav>

      <div className="sidebar-footer sidebar-footer--full">
        <button type="button" className="sidebar-item" onClick={onOpenSettings}>
          <Icon name="settings" size={17} />
          <span className="sidebar-item-label">{t('nav.settings')}</span>
        </button>
      </div>
    </aside>
  );
}
