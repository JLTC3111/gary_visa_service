import {chatCopy} from './chat-copy.js';

// Until December 2026 visitors could leave their name out. They were saved as "Visitor", in the language of the page they used.
const unnamed=new Set(Object.values(chatCopy).map(copy=>copy.visitor));

/** The name to show in the staff portal, in the portal's own language. */
export const visitorName=(name,t)=>unnamed.has(name)?t('chatVisitor'):name;
