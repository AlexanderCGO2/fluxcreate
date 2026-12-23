import type * as THREE from 'three';
/** three.js copies into whichever texture unit was used last. If the texture is still bound to unit 0, the copy is lost and the old frame stays. */
export function copyFrame(r:THREE.WebGLRenderer,texture:THREE.FramebufferTexture){r.state.activeTexture(r.getContext().TEXTURE0);r.copyFramebufferToTexture(texture);}
