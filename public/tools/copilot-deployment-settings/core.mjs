import {validateSettings,exportSettings} from '../copilot-config-shared/native-validation.mjs';
export function reviewSettings(value,acknowledged) {
 const r=validateSettings(value);
 if(!r.ok)return r;
 if(acknowledged!==true)return {...r,ok:false,errors:['Confirm that every Value is non-secret. Native settings have no type metadata.']};
 return {...r,draft:r.unset.length>0,json:exportSettings(r.value)};
}
export const exampleSettings=()=>({EnvironmentVariables:[{SchemaName:'demo_Stage',Value:'Test'},{SchemaName:'demo_SiteUrl',Value:'https://example.invalid/sites/support'}],ConnectionReferences:[{LogicalName:'demo_GitHub',ConnectionId:'',ConnectorId:'/providers/Microsoft.PowerApps/apis/shared_github'}]});
