param(
    [Parameter(Mandatory)][int]$ApplicationProcessId,
    [Parameter(Mandatory)][ValidateSet("Save", "Open")][string]$Mode,
    [Parameter(Mandatory)][string]$SelectedPath
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$scope = [System.Windows.Automation.TreeScope]::Descendants
$element = [System.Windows.Automation.AutomationElement]
$edit = [System.Windows.Automation.PropertyCondition]::new($element::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
$fileName = [System.Windows.Automation.OrCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new($element::AutomationIdProperty, "1148"),
    [System.Windows.Automation.PropertyCondition]::new($element::AutomationIdProperty, "1001")
)
$editFileName = [System.Windows.Automation.AndCondition]::new($edit, $fileName)
$dialogOfApp = [System.Windows.Automation.AndCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new($element::ProcessIdProperty, $ApplicationProcessId),
    [System.Windows.Automation.PropertyCondition]::new($element::ClassNameProperty, "#32770")
)
$primaryButton = [System.Windows.Automation.AndCondition]::new(
    [System.Windows.Automation.PropertyCondition]::new($element::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button),
    [System.Windows.Automation.OrCondition]::new(
        [System.Windows.Automation.PropertyCondition]::new($element::AutomationIdProperty, "1"),
        [System.Windows.Automation.PropertyCondition]::new($element::NameProperty, $Mode)
    )
)

$wait = [System.Diagnostics.Stopwatch]::StartNew()
Write-Output "Waiting for the native Windows $Mode dialog."
while ($wait.Elapsed.TotalSeconds -lt 20) {
    $dialog = $element::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $dialogOfApp)
    if ($null -ne $dialog) {
        $input = $dialog.FindFirst($scope, $editFileName)
        if ($null -eq $input) {
            $container = $dialog.FindFirst($scope, $fileName)
            if ($null -ne $container) {
                $input = $container.FindFirst($scope, $edit)
            }
        }
        $button = $dialog.FindFirst($scope, $primaryButton)
        if ($null -ne $input -and $null -ne $button) {
            Write-Output "Found the native Windows $Mode dialog controls."
            $input.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($SelectedPath)
            Write-Output "Entered the test path in the native Windows $Mode dialog."
            $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
            Write-Output "Selected the test file in the native Windows $Mode dialog."
            exit 0
        }
    }
    Start-Sleep -Milliseconds 200
}

throw "Could not find the native Windows $Mode file dialog controls for the installed app."
