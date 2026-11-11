/**
 * An `.admin-section` whose body folds away: the title is a button with an
 * arrow at its end (▸ closed, ▾ open). Collapsed by default. The body stays
 * MOUNTED while closed (hidden), so a section that loads or reports state on
 * mount keeps working. `actions` sit at the right of the header and never
 * toggle the section.
 */
import { type Component, createSignal, type JSX, Show, } from 'solid-js';
import './CollapsibleSection.scss';

interface Props {
    title: JSX.Element;
    description?: JSX.Element;
    actions?: JSX.Element;
    defaultOpen?: boolean;
    class?: string;
    children: JSX.Element;
}

const CollapsibleSection: Component<Props> = (props,) => {
    const [open, setOpen,] = createSignal(props.defaultOpen ?? false,);
    return (
        <section class={`admin-section admin-collapsible${open() ? ' is-open' : ''}${props.class ? ` ${props.class}` : ''}`}>
            <header class="admin-section__header admin-collapsible__header">
                <div class="admin-collapsible__heading">
                    <h2>
                        <button type="button" class="admin-collapsible__toggle" aria-expanded={open()} onClick={() => setOpen(!open(),)}>
                            <span class="admin-collapsible__title">{props.title}</span>
                            <span class="admin-collapsible__arrow" aria-hidden="true">{open() ? '▾' : '▸'}</span>
                        </button>
                    </h2>
                    <Show when={props.description}><p class="form-help-muted">{props.description}</p></Show>
                </div>
                <Show when={props.actions}><div class="admin-collapsible__actions">{props.actions}</div></Show>
            </header>
            <div class="admin-section__body admin-collapsible__body" hidden={!open()}>{props.children}</div>
        </section>
    );
};

export default CollapsibleSection;
