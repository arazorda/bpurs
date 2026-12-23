module Main where

import Lib (Age(..), Maybe(..), Person, describeMaybe, renamePerson)

foreign import data Effect :: Type -> Type
foreign import data Unit :: Type

foreign import log :: String -> Effect Unit
foreign import seq :: forall a b. Effect a -> Effect b -> Effect b
foreign import showInt :: Int -> String
foreign import appendStr :: String -> String -> String
foreign import checkNewtypeAbi :: (Int -> Age) -> String
foreign import checkMaybeAbi :: Maybe Int -> (Int -> Maybe Int) -> String

samplePerson :: Person
samplePerson = renamePerson "Ada" { name: "Old", age: Age 36 }

unwrapAge :: Age -> Int
unwrapAge (Age n) = n

main :: Effect Unit
main =
  seq (log (appendStr "nothing=" (describeMaybe showInt Nothing)))
    ( seq (log (appendStr "just=" (describeMaybe showInt (Just 42))))
        ( seq (log (appendStr "person=" (appendStr samplePerson.name (appendStr ":" (showInt (unwrapAge samplePerson.age))))))
            ( seq (log (appendStr "newtypeAbi=" (checkNewtypeAbi Age)))
                (log (appendStr "maybeAbi=" (checkMaybeAbi Nothing Just)))
            )
        )
    )
