import {generateText,Output} from 'ai';
/** One structured answer from one model call. Callers pass {model, schema, system, prompt, …} and get {object, usage}. */
export async function generateObject({schema,system,...options}) {
 const {output,usage}=await generateText({...options,instructions:system,output:Output.object({schema})});
 return {object:output,usage};
}
