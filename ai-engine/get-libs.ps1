mkdir lib -Force
$v = "2.17.2"
foreach ($a in "jackson-core","jackson-annotations","jackson-databind") {
  Invoke-WebRequest "https://repo1.maven.org/maven2/com/fasterxml/jackson/core/$a/$v/$a-$v.jar" -OutFile "lib\$a-$v.jar"
}