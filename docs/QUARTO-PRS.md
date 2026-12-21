# JSXGraph Quarto pull requests

The first three fixes are open as [#4](https://github.com/jsxgraph/jsxgraph-quarto/pull/4), [#5](https://github.com/jsxgraph/jsxgraph-quarto/pull/5) and [#6](https://github.com/jsxgraph/jsxgraph-quarto/pull/6). Their original descriptions are below. The fourth title opens a new comparison with a suggested description.

Each branch now includes the [JSXGraph 1.14.4 runtime record PR #3](https://github.com/jsxgraph/jsxgraph-quarto/pull/3). Merge #3 first, then review the remaining changes in any order. The upstream base at `5c68cfd` bundles 1.14.4 but verifies against 1.14.3. None of these comparisons includes the demo pins or linked surface features.

## [Keep assessment summaries separate from the graded answer](https://github.com/jsxgraph/jsxgraph-quarto/compare/main...aacchhee:fix/assessment-payload?expand=1&title=Keep%20assessment%20summaries%20separate%20from%20the%20graded%20answer&body=A%20summary%20callback%20that%20sorts%20nested%20points%20can%20change%20the%20answer%20sent%20for%20grading.%20A%20failed%20summary%20or%20image%20can%20also%20leave%20partial%20results%20in%20a%20reply%2C%20and%20canvas%20or%20message%20cloning%20errors%20can%20leave%20the%20request%20unanswered.%0A%0ASerialize%20the%20answer%20once%20and%20give%20the%20callback%20its%20own%20copy.%20Catch%20image%20conversion%20and%20message%20cloning%20failures%20and%20send%20a%20single%20error%20with%20the%20original%20request%20ID%20and%20no%20partial%20grading%20data.%0A%0AAll%20five%20new%20regressions%20failed%20on%20%605c68cfd%60%20and%20passed%20with%20this%20change.%20Run%20%60node%20--test%20tests%2Fboard-layout.test.mjs%60.)

Branch `aacchhee:fix/assessment-payload`

A summary callback that sorts nested points can change the answer sent for grading. A failed summary or image can also leave partial results in a reply, and canvas or message cloning errors can leave the request unanswered.

Serialize the answer once and give the callback its own copy. Catch image conversion and message cloning failures and send a single error with the original request ID and no partial grading data.

All five new regressions failed on `5c68cfd` and passed with this change. Run `node --test tests/board-layout.test.mjs`.

## [Keep each asynchronous assessment request with one registration](https://github.com/jsxgraph/jsxgraph-quarto/compare/main...aacchhee:fix/assessment-registration?expand=1&title=Keep%20each%20asynchronous%20assessment%20request%20with%20one%20registration&body=Replacing%20the%20registered%20provider%20while%20a%20request%20is%20awaiting%20its%20answer%20or%20summary%20can%20pair%20one%20answer%20with%20another%20provider%E2%80%99s%20summary%20or%20board.%20An%20invalid%20replacement%20also%20discards%20the%20previous%20working%20provider.%0A%0AValidate%20a%20replacement%20before%20installing%20it%20and%20use%20one%20registration%20throughout%20each%20request.%20Later%20requests%20can%20immediately%20use%20the%20new%20provider.%0A%0AAll%20three%20new%20regressions%20failed%20on%20%605c68cfd%60%20and%20passed%20with%20this%20change.%20Run%20%60node%20--test%20tests%2Fboard-layout.test.mjs%60.)

Branch `aacchhee:fix/assessment-registration`

Replacing the registered provider while a request is awaiting its answer or summary can pair one answer with another provider’s summary or board. An invalid replacement also discards the previous working provider.

Validate a replacement before installing it and use one registration throughout each request. Later requests can immediately use the new provider.

All three new regressions failed on `5c68cfd` and passed with this change. Run `node --test tests/board-layout.test.mjs`.

## [Respect reload=false on individual JSXGraph boards](https://github.com/jsxgraph/jsxgraph-quarto/compare/main...aacchhee:fix/reload-false?expand=1&title=Respect%20reload%3Dfalse%20on%20individual%20JSXGraph%20boards&body=Quarto%20passes%20a%20block%20attribute%20such%20as%20%60reload%3Dfalse%60%20as%20a%20string.%20Lua%20treats%20that%20string%20as%20true%2C%20so%20the%20generated%20board%20shows%20a%20reload%20button%20even%20when%20the%20author%20explicitly%20disabled%20it.%0A%0AEnable%20reload%20for%20boolean%20true%20and%20the%20string%20%60true%60.%20Check%20the%20generated%20button%20and%20handler%20for%20inherited%20settings%20and%20both%20block%20overrides%2C%20with%20the%20document%20default%20omitted%2C%20disabled%2C%20or%20enabled.%0A%0AAll%20three%20rendered%20cases%20failed%20on%20%605c68cfd%60%20and%20passed%20with%20this%20change%20under%20Quarto%201.8.27.%20Run%20%60node%20--test%20tests%2Freload.output.test.mjs%60.)

Branch `aacchhee:fix/reload-false`

Quarto passes a block attribute such as `reload=false` as a string. Lua treats that string as true, so the generated board shows a reload button even when the author explicitly disabled it.

Enable reload for boolean true and the string `true`. Check the generated button and handler for inherited settings and both block overrides, with the document default omitted, disabled, or enabled.

All three rendered cases failed on `5c68cfd` and passed with this change under Quarto 1.8.27. Run `node --test tests/reload.output.test.mjs`.

## [Keep the full board visible on an immediate first resize](https://github.com/jsxgraph/jsxgraph-quarto/compare/main...aacchhee:fix/first-board-resize?expand=1&title=Keep%20the%20full%20board%20visible%20on%20an%20immediate%20first%20resize&body=A%20board%20created%20at%20600%20%C3%97%20200%20and%20immediately%20narrowed%20to%20273%20%C3%97%20200%20can%20show%20only%20x%20from%20%E2%88%922%20to%206.19%2C%20cropping%20the%20requested%20interval%20from%200%20to%2014.%20The%20bridge%20reads%20a%20mixture%20of%20the%20new%20width%20and%20old%20scale%20and%20treats%20that%20as%20a%20pan.%0A%0ARemember%20the%20visible%20box%20when%20the%20board%20emits%20its%20boundingbox%20event.%20Ignore%20events%20from%20our%20own%20fit%20operations%20and%20keep%20the%20native%20resize%20observer.%0A%0ATwo%20new%20synchronous%20tests%20cover%20the%20initial%20and%20panned%20views.%20Both%20failed%20on%20the%201.14.4%20runtime%20branch%20and%20passed%20after%20this%20change.%20All%2038%20checks%20passed%20locally%20under%20Quarto%201.8.27%20and%20headless%20Chromium.%20This%20branch%20builds%20on%20%233.)

Branch `aacchhee:fix/first-board-resize`

A board created at 600 × 200 and immediately narrowed to 273 × 200 can show only x from −2 to 6.19, cropping the requested interval from 0 to 14. The bridge reads a mixture of the new width and old scale and treats that as a pan.

Remember the visible box when the board emits its boundingbox event. Ignore events from our own fit operations and keep the native resize observer.

Two new synchronous tests cover the initial and panned views. Both failed on the 1.14.4 runtime branch and passed after this change. All 38 checks passed locally under Quarto 1.8.27 and headless Chromium. This branch builds on #3.
