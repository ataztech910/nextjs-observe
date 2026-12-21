export const PROMPT_SENT = 'semantic.prompt-sent'
export const REPORT_RENDERED = 'semantic.report-rendered'

/** These projections describe countable signals without reading the text of prompts or replies. */
export const goalSignalColumns = `
  CASE WHEN json_type(c.body, '$.interaction.prompt') = 'text'
    AND length(trim(json_extract(c.body, '$.interaction.prompt'))) > 0
    AND coalesce(json_extract(c.body, '$.interaction.output.part'), 0) = 0 THEN 1 ELSE 0 END AS promptSent,
  CASE WHEN json_extract(c.body, '$.interaction.status') = 'failed'
    OR json_extract(c.body, '$.state.generatedUi.status') IN ('generated', 'attempted', 'failed') THEN NULL
    WHEN json_extract(c.body, '$.state.generatedUi.status') = 'committed'
      THEN json_extract(c.body, '$.state.generatedUi.interactionId')
    ELSE (
      SELECT json_extract(component.value, '$.id') FROM json_each(c.body, '$.state.components') component
      WHERE json_extract(component.value, '$.type') = 'studio-report'
        AND coalesce(json_extract(component.value, '$.data.building'), 0) = 0
        AND json_type(component.value, '$.data.spec') = 'object'
        AND coalesce(json_extract(component.value, '$.visible'), 1) = 1
      LIMIT 1
    )
  END AS renderedReport
`
