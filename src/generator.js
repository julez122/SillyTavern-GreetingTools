/**
 * Shared greeting generation utilities.
 * Used by both the Greeting Tools popup and the inline greeting selector.
 */

import { characters, generateRaw, substituteParams, name1, name2, this_chid, user_avatar } from '../../../../../script.js';
import { Popup, POPUP_TYPE } from '../../../../popup.js';
import { t } from '../../../../i18n.js';
import { escapeRegex } from '../../../../utils.js';
import { greetingToolsSettings } from './settings.js';
import { getGreetingToolsData, generateGreetingId } from './data.js';
import { loader } from '/scripts/action-loader.js';
import { world_info } from '../../../../world-info.js';
import { buildLorebookContext, getCharacterLorebooks } from './lorebooks.js';
import { createLorebookControls } from './lorebook-controls.js';

/** Default placeholder text for the generate greeting popup */
const GENERATE_GREETING_PLACEHOLDER = t`Describe what kind of greeting scenario you want to generate. Leave empty for a general new greeting based on the character.`;

/**
 * @typedef {Object} GeneratePopupResult
 * @property {string} prompt - The custom prompt text (empty for default)
 * @property {boolean} generateTitleDesc - Whether to generate title and description
 * @property {import('./lorebooks.js').GreetingLorebooks} lorebooks - Selected full lorebooks
 */

/**
 * Shows a popup for the user to enter a custom prompt for greeting generation.
 * @param {object} [options] - Popup options
 * @param {string} [options.title] - Custom title for the popup (default: "Generate Greeting")
 * @returns {Promise<GeneratePopupResult | null>} The options or null if cancelled
 */
export async function showGenerateGreetingPopup({ title: popupTitle } = {}) {
    const context = SillyTavern.getContext();
    const lorebookControls = createLorebookControls({
        characterBooks: getCharacterLorebooks(characters[this_chid], world_info.charLore),
        bookNames: context.getWorldInfoNames(),
        personaBook: context.powerUserSettings.persona_description_lorebook,
    });

    // Keep the native scenario input and title/description checkbox.
    const container = document.createElement('div');
    container.classList.add('flex-container', 'flexFlowColumn', 'gap5');

    const header = document.createElement('h3');
    header.textContent = popupTitle || t`Generate Greeting`;
    header.style.cssText = 'border-bottom: 1px solid var(--SmartThemeBorderColor);padding-bottom: 5px;';
    container.appendChild(header);

    const description = document.createElement('p');
    description.textContent = t`Scenario or prompt for the new greeting:`;
    description.style.cssText = 'margin-bottom: 5px; font-size: 12px;';
    container.appendChild(description);

    const popup = new Popup(container, POPUP_TYPE.INPUT, '', {
        large: false,
        rows: 7,
        placeholder: GENERATE_GREETING_PLACEHOLDER,
        okButton: t`Generate`,
        cancelButton: t`Cancel`,
        onClosing: popup => typeof popup.value !== 'string' || lorebookControls.validate(),
        customInputs: [
            {
                type: 'checkbox',
                id: 'greeting_gen_title_desc',
                defaultState: true,
                label: t`Also generate title and description`,
            },
        ],
    });
    popup.inputControls.prepend(lorebookControls.element);
    
    const textarea = 
    popup.inputControls.querySelector('textarea');
    if (textarea) textarea.style.style.marginBottom = 'unset';

    const result = await popup.show();
    if (typeof result !== 'string') return null;

    const generateTitleDesc = popup.inputResults.get('greeting_gen_title_desc');

    return {
        prompt: result.trim(),
        generateTitleDesc: generateTitleDesc === true,
        lorebooks: lorebookControls.getSelection(),
    };
}

/**
 * Checks whether the given text contains the character or user name as whole words (case-sensitive).
 * @param {string} text - The text to check
 * @returns {boolean} True if the text contains either name
 */
export function textContainsNames(text) {
    if (!text) return false;

    const charName = characters[this_chid]?.name || name2 || '';
    const userName = name1 || '';

    if (charName && new RegExp(`\\b${escapeRegex(charName)}\\b`).test(text)) return true;
    if (userName && new RegExp(`\\b${escapeRegex(userName)}\\b`).test(text)) return true;

    return false;
}

/**
 * Replaces character and user names with macros in the given text (case-sensitive, whole word).
 * @param {string} text - The text to process
 * @returns {string} Text with names replaced by macros
 */
export function replaceNamesWithMacros(text) {
    const charName = characters[this_chid]?.name || name2 || '';
    const userName = name1 || '';    if (!charName && !userName) return text;

    let result = text;

    if (charName) {
        result = result.replace(new RegExp(`\\b${escapeRegex(charName)}\\b`, 'g'), '{{char}}');
    }
    if (userName) {
        result = result.replace(new RegExp(`\\b${escapeRegex(userName)}\\b`, 'g'), '{{user}}');
    }

    return result;
}

/**
 * Collects all existing greeting titles for context.
 * @param {string} [chid] - Character ID (defaults to this_chid)
 * @returns {string} Formatted list of existing titles, or empty string
 */
export function getAllExistingTitles(chid = this_chid) {
    const metadata = getGreetingToolsData({ chid });
    const titles = [];

    if (metadata.mainGreeting?.title) {
        titles.push(metadata.mainGreeting.title);
    }

    for (const greetingId of Object.keys(metadata.greetings)) {
        const greeting = metadata.greetings[greetingId];
        if (greeting?.title) {
            titles.push(greeting.title);
        }
    }

    return titles.length > 0 ? titles.map(t => `- ${t}`).join('\n') : '';
}

/**
 * Resolves GreetingTools-specific macros before passing text to SillyTavern.
 * This avoids relying on substituteParams() for extension-defined dynamic macros.
 *
 * @param {string} template - Prompt template to process
 * @param {Record<string, unknown>} macros - GreetingTools-specific macro values
 * @returns {string} Prompt with GreetingTools macros resolved
 */
function resolveGreetingToolsMacros(template, macros = {}) {
    let result = String(template ?? '');

    // Resolve GreetingTools-specific {{#if key}} ... {{/if}} blocks.
    for (const [key, rawValue] of Object.entries(macros)) {
        const value = rawValue == null ? '' : String(rawValue);

        const ifPattern = new RegExp(
            `{{#if\\s+${escapeRegex(key)}\\s*}}([\\s\\S]*?){{\\/if}}`,
            'g',
        );

        result = result.replace(
            ifPattern,
            (_match, content) => value.trim().length > 0 ? content : '',
        );
    }

    // Replace GreetingTools-specific {{key}} macros.
    for (const [key, rawValue] of Object.entries(macros)) {
        const value = rawValue == null ? '' : String(rawValue);

        const macroPattern = new RegExp(
            `{{\\s*${escapeRegex(key)}\\s*}}`,
            'g',
        );

        // Function replacement prevents $, $&, $1, etc. in user text
        // from being interpreted specially by String.replace().
        result = result.replace(macroPattern, () => value);
    }

    return result;
}

/**
 * Generates greeting content using LLM.
 * @param {string} customPrompt - Optional custom prompt from user
 * @param {object} [options] - Generation options
 * @param {string} [options.loaderMessage] - Custom loader message
 * @param {string} [options.existingTitles] - Pre-computed existing titles (if not provided, fetched from metadata)
 * @param {import('./lorebooks.js').GreetingLorebooks} [options.lorebooks] - Full lorebooks selected in the popup
 * @param {() => boolean} [options.isCurrent] - Whether the original generation target is still selected
 * @returns {Promise<string | null>} Generated greeting content or null on failure
 */
export async function generateGreetingContent(customPrompt, { loaderMessage, existingTitles: providedTitles, lorebooks, isCurrent = () => true } = {}) {
    // Build dynamic macros
    const existingTitles = providedTitles ?? getAllExistingTitles();
    const dynamicMacros = {
        existingTitles,
        customPrompt: customPrompt || '',
    };

    // Resolve GreetingTools macros locally first, then let SillyTavern
    // resolve its normal macros such as {{char}} and {{user}}.
    const systemPromptTemplate = resolveGreetingToolsMacros(
        greetingToolsSettings.generateGreetingSystemPrompt,
        dynamicMacros,
    );
    let systemPrompt = substituteParams(systemPromptTemplate);

    // Use configurable prompts from settings
    const rawPromptTemplate = customPrompt
        ? greetingToolsSettings.generationPromptWithTheme
        : greetingToolsSettings.generationPromptWithoutTheme;
    const promptTemplate = resolveGreetingToolsMacros(
        rawPromptTemplate,
        dynamicMacros,
    );
    const prompt = substituteParams(promptTemplate);

    const greetingLoader = loader.show({
        message: loaderMessage || t`Generating new greeting...`,
    });

    try {
        const context = SillyTavern.getContext();
        const lorebookContext = await buildLorebookContext(lorebooks, {
            userName: name1,
            characterName: characters[this_chid]?.name || name2,
            loadWorldInfo: async name => {
                if (!context.getWorldInfoNames().includes(name)) {
                    throw new Error(t`Lorebook not found: ${name}`);
                }
                return context.loadWorldInfo(name);
            },
        });
        if (!isCurrent()) return null;
        if (lorebookContext) systemPrompt += `\n\n${substituteParams(lorebookContext)}`;

        const response = await generateRaw({
            prompt,
            systemPrompt,
            instructOverride: true,
        });
        if (!isCurrent()) return null;

        console.info('[GreetingTools] Generated greeting content', { text: response });

        if (!response || typeof response !== 'string') {
            toastr.error(t`No response from LLM`);
            return null;
        }

        // Clean up the response - remove any leading/trailing whitespace
        let content = response.trim();

        if (!content) {
            toastr.error(t`Generated content is empty`);
            return null;
        }

        // Replace character/user names with macros if setting is enabled
        if (greetingToolsSettings.replaceNamesWithMacros) {
            content = replaceNamesWithMacros(content);
        }

        return content;
    } catch (error) {
        console.error('[GreetingTools] Failed to generate greeting:', error);
        toastr.error(t`Failed to generate greeting: ${error.message}`);
        return null;
    } finally {
        await greetingLoader.hide();
    }
}

/**
 * Generates title and description for a greeting.
 * @param {string} greetingContent - The greeting content to generate title/desc for
 * @param {object} [options] - Generation options
 * @param {string} [options.existingTitles] - Already formatted existing titles string
 * @param {boolean} [options.showLoader=true] - Whether to show the blocking loader
 * @returns {Promise<{ title: string, description: string } | null>} Generated title/desc or null on failure
 */
export async function generateTitleAndDescription(greetingContent, { existingTitles, showLoader = true } = {}) {
    if (!greetingContent || greetingContent.trim().length === 0) {
        toastr.warning(t`Cannot generate without greeting content`);
        return null;
    }

    const character = characters[this_chid];
    if (!character) return null;

    const titles = existingTitles ?? getAllExistingTitles();

    const dynamicMacros = {
        charDescription: character.description || '',
        charPersonality: character.personality || '',
        scenario: character.scenario || '',
        existingTitles: titles,
    };

    const systemPromptTemplate = resolveGreetingToolsMacros(
        greetingToolsSettings.generateSystemPrompt,
        dynamicMacros,
    );
    const systemPrompt = substituteParams(systemPromptTemplate);
    const prompt = greetingContent;

    const genLoader = showLoader
        ? loader.show({ message: t`Generating title and description...` })
        : null;

    try {
        const response = await generateRaw({
            prompt,
            systemPrompt,
            instructOverride: true,
        });

        // Log full response for debugging
        console.info('[GreetingTools] LLM response for title/description', { text: response });

        if (!response || typeof response !== 'string') {
            toastr.error(t`No response from LLM`);
            return null;
        }

        // Parse code blocks from response
        const titleMatch = response.match(/```title\s*\n?([\s\S]*?)```/i);
        const descMatch = response.match(/```description\s*\n?([\s\S]*?)```/i);

        let title = titleMatch?.[1]?.trim() ?? '';
        let description = descMatch?.[1]?.trim() ?? '';

        // Fallback: if no code blocks, try to extract from plain text
        if (!title && !description) {
            const lines = response.trim().split('\n').filter(l => l.trim());
            if (lines.length >= 1) {
                // First non-empty line as title, rest as description
                title = lines[0].replace(/^(title:|#|\*)+\s*/i, '').trim();
                if (lines.length >= 2) {
                    description = lines.slice(1).join(' ').replace(/^(description:|#|\*)+\s*/i, '').trim();
                }
                console.log('[GreetingTools] Used fallback parsing for title/description response');
            }
        }

        if (!title) {
            toastr.error(t`Could not parse title from LLM response`);
            return null;
        }

        return { title, description };
    } catch (error) {
        // Don't show error toast for intentional user aborts
        const isAborted = error?.name === 'AbortError' || error?.message?.includes('Cancelled');
        if (isAborted) {
            console.log('[GreetingTools] Title/description generation was cancelled by user');
        } else {
            console.error('[GreetingTools] Failed to generate title/description:', error);
            toastr.error(t`Generation failed: ${error.message}`);
        }
        return null;
    } finally {
        await genLoader?.hide();
    }
}

/**
 * @typedef {Object} GeneratedGreeting
 * @property {string} id - Unique greeting ID
 * @property {string} content - Generated greeting content
 * @property {string} title - Generated or default title
 * @property {string} description - Generated or empty description
 */

/**
 * Unified greeting generation flow - shows popup, generates content, optionally generates title/desc.
 * @param {object} [options] - Generation options
 * @param {string} [options.popupTitle] - Custom popup title
 * @param {string} [options.defaultTitle] - Default title if not generating title/desc
 * @param {string} [options.loaderMessage] - Custom loader message for content generation
 * @param {string} [options.existingTitles] - Pre-computed existing titles for context
 * @param {(content: string) => void} [options.onContentGenerated] - Callback after content is generated (before title/desc)
 * @returns {Promise<GeneratedGreeting | null>} Generated greeting data or null if cancelled/failed
 */
export async function generateGreetingFlow({
    popupTitle,
    defaultTitle = '',
    loaderMessage,
    existingTitles,
    onContentGenerated,
} = {}) {
    const context = SillyTavern.getContext();
    const target = {
        character: characters[this_chid]?.avatar,
        chat: context.getCurrentChatId(),
        persona: user_avatar,
        userName: name1,
    };
    const isCurrent = () => {
        const current = SillyTavern.getContext();
        const matches = characters[this_chid]?.avatar === target.character
            && current.getCurrentChatId() === target.chat
            && user_avatar === target.persona && name1 === target.userName;
        if (!matches) toastr.warning(t`The character, persona, or chat changed. Please generate the greeting again.`);
        return matches;
    };

    // Show popup
    const popupResult = await showGenerateGreetingPopup({ title: popupTitle });
    if (popupResult === null) return null;
    if (!isCurrent()) return null;

    const { prompt: customPrompt, generateTitleDesc, lorebooks } = popupResult;

    /** @type {Set<JQuery<HTMLElement>>} */
    const tempToasts = new Set();

    // Show wrapping loader
    const wrappingLoader = loader.show({ toastMode: loader.ToastMode.NONE });

    try {
        // Generate content
        const content = await generateGreetingContent(customPrompt, {
            loaderMessage,
            existingTitles,
            lorebooks,
            isCurrent,
        });
        if (!content) return null;

        // Notify caller that content is ready (useful for UI updates)
        onContentGenerated?.(content);

        // Initialize result
        let title = defaultTitle;
        let description = '';

        if (generateTitleDesc) {
            // Show persistent success toast
            const successToast = toastr.success(t`Greeting content generated`, '', {
                timeOut: 0,
                extendedTimeOut: 0,
                tapToDismiss: false,
            });
            tempToasts.add(successToast);

            // Generate title/description
            const generated = await generateTitleAndDescription(content, { existingTitles });
            if (!isCurrent()) return null;
            if (generated) {
                title = generated.title;
                description = generated.description;
            }
        }

        return {
            id: generateGreetingId(),
            content,
            title,
            description,
        };
    } finally {
        // Clear temp toasts
        for (const toast of tempToasts) {
            toastr.clear(toast, { force: true });
        }
        tempToasts.clear();
        await wrappingLoader.hide();
    }
}
