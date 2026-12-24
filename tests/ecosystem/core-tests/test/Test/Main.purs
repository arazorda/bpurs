module Test.Main where

import Prelude

import Effect (Effect)
import Effect.Aff (launchAff_)
import Effect.Class (liftEffect)
import Effect.Console (log)
import Test.Aff as TestAff
import Test.Argonaut as TestArgonaut
import Test.Arrays as TestArrays
import Test.Lists as TestLists
import Test.OrderedCollections as TestOrdered
import Test.Parsing as TestParsing
import Test.Prelude as TestPrelude
import Test.Strings as TestStrings

main :: Effect Unit
main = launchAff_ do
  n1 <- liftEffect TestPrelude.runTests
  n2 <- liftEffect TestArrays.runTests
  n3 <- liftEffect TestStrings.runTests
  n4 <- liftEffect TestLists.runTests
  n5 <- liftEffect TestOrdered.runTests
  n6 <- liftEffect TestParsing.runTests
  n7 <- liftEffect TestArgonaut.runTests
  n8 <- TestAff.runTests
  let total = n1 + n2 + n3 + n4 + n5 + n6 + n7 + n8
  liftEffect do
    log $ "suite.prelude=" <> show n1
    log $ "suite.arrays=" <> show n2
    log $ "suite.strings=" <> show n3
    log $ "suite.lists=" <> show n4
    log $ "suite.ordered-collections=" <> show n5
    log $ "suite.parsing=" <> show n6
    log $ "suite.argonaut=" <> show n7
    log $ "suite.aff=" <> show n8
    log $ "total.assertions=" <> show total
    log "CORE_TESTS_OK"
