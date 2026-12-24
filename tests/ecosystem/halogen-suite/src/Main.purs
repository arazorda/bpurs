module Main where

import Prelude

import CSS as CSS
import CSS.Render as CSSR
import Control.Monad.Free (foldFree)
import Control.Parallel (parSequence)
import Data.Array as Array
import Data.Foldable (foldl, traverse_)
import Data.Maybe (Maybe(..), fromMaybe)
import Data.String as String
import Data.Tuple (Tuple(..))
import Effect (Effect)
import Effect.Aff (Aff, delay, forkAff, joinFiber, launchAff_)
import Effect.Aff as Aff
import Effect.Class (liftEffect)
import Effect.Console (log)
import Effect.Ref as Ref
import Halogen as H
import Halogen.HTML as HH
import Halogen.HTML.CSS as HCSS
import Halogen.HTML.Core as HC
import Halogen.HTML.Events as HE
import Halogen.HTML.Properties as HP
import Halogen.Query.HalogenM (HalogenF(..), HalogenM(..))
import Halogen.Subscription as HS
import Halogen.VDom.DOM.Prop as VProp
import Halogen.VDom.Types as VDom
import Unsafe.Coerce (unsafeCoerce)
import Web.Event.Event (EventType(..))

type State =
  { count :: Int
  , items :: Array String
  , label :: String
  }

data Action
  = Increment
  | Decrement
  | AddItem String
  | Reset

data Output
  = CountChanged Int
  | ItemAdded String

initialState :: Unit -> State
initialState _ =
  { count: 0
  , items: [ "alpha", "beta" ]
  , label: "bpurs-halogen"
  }

render :: forall m. State -> H.ComponentHTML Action () m
render st =
  HH.div
    [ HP.id "app"
    , HP.class_ (HH.ClassName "container")
    , HCSS.style do
        CSS.display CSS.flex
        CSS.padding (CSS.px 8.0) (CSS.px 12.0) (CSS.px 8.0) (CSS.px 12.0)
        CSS.color (CSS.rgb 30 40 50)
    ]
    [ HH.h1 [ HP.class_ (HH.ClassName "title") ] [ HH.text (st.label <> ": " <> show st.count) ]
    , HH.button
        [ HP.id "inc-btn"
        , HP.disabled (st.count >= 10)
        , HE.onClick \_ -> Increment
        ]
        [ HH.text "+" ]
    , HH.ul [ HP.class_ (HH.ClassName "items") ]
        (Array.mapWithIndex renderItem st.items)
    ]
  where
  renderItem idx item =
    HH.li [ HP.id ("item-" <> show idx) ] [ HH.text item ]

handleAction :: forall m. Monad m => Action -> H.HalogenM State Action () Output m Unit
handleAction = case _ of
  Increment -> do
    st <- H.modify \s -> s { count = s.count + 1 }
    H.raise (CountChanged st.count)
  Decrement -> do
    st <- H.modify \s -> s { count = s.count - 1 }
    H.raise (CountChanged st.count)
  AddItem item -> do
    H.modify_ \s -> s { items = Array.snoc s.items item }
    H.raise (ItemAdded item)
  Reset -> do
    H.modify_ \s -> s { count = 0, items = [] }
    H.raise (CountChanged 0)

component :: forall q m. Monad m => H.Component q Unit Output m
component = H.mkComponent
  { initialState
  , render
  , eval: H.mkEval H.defaultEval { handleAction = handleAction }
  }

-- Render Halogen HTML / VDom tree deterministically to a string (no browser DOM needed).
renderProp :: forall i. VProp.Prop i -> String
renderProp = case _ of
  VProp.Attribute _ k v -> k <> "=\"" <> v <> "\""
  VProp.Property k _ -> "prop:" <> k
  VProp.Handler (EventType ev) _ -> "on:" <> ev
  VProp.Ref _ -> "ref"

renderVDom :: forall p i. VDom.VDom (Array (VProp.Prop i)) p -> String
renderVDom = case _ of
  VDom.Text t -> t
  VDom.Elem _ (VDom.ElemName tag) props children ->
    let
      attrStr =
        if Array.null props then ""
        else " " <> String.joinWith " " (map renderProp props)
      childStr = String.joinWith "" (map renderVDom children)
    in
      "<" <> tag <> attrStr <> ">" <> childStr <> "</" <> tag <> ">"
  VDom.Keyed _ (VDom.ElemName tag) props children ->
    let
      attrStr =
        if Array.null props then ""
        else " " <> String.joinWith " " (map renderProp props)
      childStr = String.joinWith "" (map (\(Tuple k v) -> "[" <> k <> ":" <> renderVDom v <> "]") children)
    in
      "<" <> tag <> attrStr <> ">" <> childStr <> "</" <> tag <> ">"
  VDom.Widget _ -> "<widget/>"
  VDom.Grafted g -> renderVDom (VDom.runGraft g)

renderHTML :: forall p i. HC.HTML p i -> String
renderHTML (HC.HTML vdom) = renderVDom vdom

-- Pure interpreter for HalogenM state & output actions (uses Control.Monad.Free.foldFree).
runHalogenPure
  :: forall state action slots output a
   . Ref.Ref state
  -> Ref.Ref (Array output)
  -> HalogenM state action slots output Effect a
  -> Effect a
runHalogenPure stRef outRef (HalogenM free) = foldFree go free
  where
  go :: HalogenF state action slots output Effect ~> Effect
  go = case _ of
    State f -> do
      st <- Ref.read stRef
      let Tuple res st' = f st
      Ref.write st' stRef
      pure res
    Raise out next -> do
      Ref.modify_ (\arr -> Array.snoc arr out) outRef
      pure next
    Lift eff -> eff
    Subscribe _ k -> pure (k (unsafeCoerce 0))
    Unsubscribe _ next -> pure next
    ChildQuery _ -> pure (unsafeCoerce unit)
    Par _ -> pure (unsafeCoerce unit)
    Fork _ k -> pure (k (unsafeCoerce 0))
    Join _ next -> pure next
    Kill _ next -> pure next
    GetRef _ k -> pure (k Nothing)

showOutput :: Output -> String
showOutput = case _ of
  CountChanged n -> "CountChanged(" <> show n <> ")"
  ItemAdded s -> "ItemAdded(" <> s <> ")"

main :: Effect Unit
main = launchAff_ do
  -- 1. Render initial Halogen component HTML + VDom + Grafted bimap fusion
  let
    st0 = initialState unit
    html0 = render st0
    -- Apply map/bimap on HTML to exercise VDom.Grafted & VDom.runGraft
    htmlMapped = map identity html0
    rendered0 = renderHTML htmlMapped

  -- 2. Render CSS stylesheet via halogen-css / css
  let
    sheetHtml = HCSS.stylesheet do
      CSS.fromString ".card" CSS.? do
        CSS.backgroundColor (CSS.rgb 240 245 250)
        CSS.borderRadius (CSS.px 4.0) (CSS.px 4.0) (CSS.px 4.0) (CSS.px 4.0)
    cssRendered = fromMaybe "" $ CSSR.renderedSheet $ CSSR.render do
      CSS.fromString ".btn" CSS.? do
        CSS.display CSS.inlineBlock
        CSS.color (CSS.rgb 10 20 30)

  -- 3. Execute HalogenM state transitions & raised outputs
  Tuple finalState outputs <- liftEffect do
    stRef <- Ref.new st0
    outRef <- Ref.new []
    let actions = [ Increment, Increment, AddItem "gamma", Decrement, Increment ]
    traverse_ (\act -> runHalogenPure stRef outRef (handleAction act)) actions
    st <- Ref.read stRef
    outs <- Ref.read outRef
    pure (Tuple st outs)

  let renderedFinal = renderHTML (render finalState)

  -- 4. Exercise Halogen.Subscription (create, filter, map, subscribe, notify, unsubscribe)
  subLog <- liftEffect do
    { emitter, listener } <- HS.create
    accRef <- Ref.new ([] :: Array Int)
    let evenDoubled = map (_ * 2) (HS.filter (\n -> mod n 2 == 0) emitter)
    sub <- HS.subscribe evenDoubled \v ->
      Ref.modify_ (\a -> Array.snoc a v) accRef
    traverse_ (HS.notify listener) [ 1, 2, 3, 4, 5, 6 ]
    HS.unsubscribe sub
    HS.notify listener 8
    Ref.read accRef

  -- 5. Exercise Aff fibers + parallel execution (Control.Parallel + Effect.Aff)
  f1 <- forkAff (delay (Aff.Milliseconds 5.0) *> pure 10)
  f2 <- forkAff (delay (Aff.Milliseconds 5.0) *> pure 32)
  sumFiber <- (+) <$> joinFiber f1 <*> joinFiber f2
  parVals <- parSequence [ pure 1, pure 2, pure 3, pure 4 ]
  let parSum = foldl (+) 0 parVals

  liftEffect do
    log $ "html.initial=" <> rendered0
    log $ "html.final=" <> renderedFinal
    log $ "html.sheet=" <> renderHTML sheetHtml
    log $ "css.rendered=" <> String.replaceAll (String.Pattern "\n") (String.Replacement " ") cssRendered
    log $ "state.final.count=" <> show finalState.count <> " items=" <> show finalState.items
    log $ "outputs=" <> String.joinWith "," (map showOutput outputs)
    log $ "subscriptions=" <> show subLog
    log $ "aff.fiberSum=" <> show sumFiber <> " parSum=" <> show parSum
    log $ "component.constructed=" <> show (checkComponent component)
    log "HALOGEN_SUITE_OK"
  where
  checkComponent :: forall q. H.Component q Unit Output Aff -> Boolean
  checkComponent _ = true
