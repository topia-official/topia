import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { TopiaEngine, buildPublishedPage } from '../index.js'

it('publishes only owned blocks, matching records and visible columns', () => {
  const dir = mkdtempSync(join(tmpdir(),'topia-publish-'))
  const engine = new TopiaEngine({workspaceDir:dir})
  try {
    const page = engine.createPage({parentId:engine.getSpaces()[0].id,parentTable:'space',title:'Public'})
    const sub = engine.createPage({parentId:page.id,parentTable:'block',title:'Child'})
    const source = engine.createBlock({parentId:sub.id,type:'synced_block'})
    engine.createBlock({parentId:source.id,type:'text',title:'PRIVATE_BODY'})
    engine.createSyncedReference(source.id,page.id)
    const {collection,view} = engine.createDatabase({parentId:page.id,parentTable:'block',inline:true,schema:{
      title:{id:'title',name:'Name',type:'title'},private:{id:'private',name:'PRIVATE_FIELD',type:'text'}
    }})
    engine.updateDatabaseView(view.id,{format:{...view.format,properties:[{property:'private',visible:false}]},query:{search_query:'Visible'}})
    const row = engine.createDatabaseRow(collection.id,{private:[['PRIVATE_VALUE']]},'Visible record')
    engine.createDatabaseRow(collection.id,{},'PRIVATE_ROW')
    engine.createBlock({parentId:row.id,type:'text',title:'PRIVATE_RECORD_BODY'})
    const raw = JSON.stringify(buildPublishedPage(engine,page.id,{},false).document)
    expect(raw).toContain('Visible record')
    expect(raw).toContain('Child')
    expect(raw).not.toContain('PRIVATE_')
    expect(raw).not.toContain(source.id)
    expect(raw).not.toContain(row.id)
    const expanded = JSON.stringify(buildPublishedPage(engine,page.id).document)
    expect(expanded).toContain('"kind":"subpage"')
    expect(expanded).toContain('PRIVATE_RECORD_BODY')
    expect(expanded).not.toContain('PRIVATE_ROW')
    expect(expanded).not.toContain('PRIVATE_FIELD')
    expect(expanded).not.toContain('PRIVATE_VALUE')
    expect(expanded).not.toContain(row.id)
  } finally {engine.close();rmSync(dir,{recursive:true,force:true})}
})

it('shares merged cells once and excludes collapsed database groups', () => {
  const dir = mkdtempSync(join(tmpdir(),'topia-publish-table-'))
  const engine = new TopiaEngine({workspaceDir:dir})
  try {
    const page = engine.createPage({parentId:engine.getSpaces()[0].id,parentTable:'space',title:'Tables'})
    const grid = engine.createSimpleTable({parentId:page.id})
    engine.updateBlockProperties(grid.content[0]!,{col_1:[['Merged heading']],col_2:[['COVERED_CELL']]})
    engine.updateBlockFormat(grid.id,{table_block_header_column:true,table_block_cell_merges:[
      {rowIds:grid.content.slice(0,2),columnIds:['col_1','col_2']}
    ]})
    const {collection,view} = engine.createDatabase({parentId:page.id,parentTable:'block',inline:true,schema:{
      title:{id:'title',name:'Name',type:'title'},done:{id:'done',name:'Done',type:'checkbox'}
    }})
    engine.createDatabaseRow(collection.id,{done:true},'COLLAPSED_RECORD')
    engine.createDatabaseRow(collection.id,{done:false},'Open task')
    engine.updateDatabaseView(view.id,{query:{group_by:{property:'done',collapsed:['checked']}}})
    const {document} = buildPublishedPage(engine,page.id)
    const cell = document.body[0]?.children?.[0]?.children?.[0]
    expect(cell).toMatchObject({kind:'th',rowSpan:2,colSpan:2,children:[{kind:'text',text:'Merged heading'}]})
    const raw = JSON.stringify(document)
    expect(raw).toContain('Open task')
    expect(raw).not.toContain('COVERED_CELL')
    expect(raw).not.toContain('COLLAPSED_RECORD')
  } finally {engine.close();rmSync(dir,{recursive:true,force:true})}
})
